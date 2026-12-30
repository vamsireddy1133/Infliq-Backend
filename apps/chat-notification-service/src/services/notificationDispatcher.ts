import { getInternalServiceToken, getUserSummaries } from '@infliq/shared';
import { logger, redis } from '../config';
import { NotificationModel } from '../models/notification';
import { sendPushToUser } from './fcmService';

const AUTH_SERVICE_URL = (process.env.AUTH_SERVICE_URL || 'http://auth-user-service:3001').replace(/\/$/, '');

export interface DispatchNotificationInput {
  userId: string;
  actorId?: string | null;
  type: string;
  title?: string;
  body: string;
  targetType?: string | null;
  targetId?: string | null;
  data?: Record<string, string>;
}

interface UserNotifPrefs {
  pauseAll: boolean;
  pushLikesComments: boolean;
  pushMessagesCalls: boolean;
  pushFollowersRequests: boolean;
  pushLiveVideo: boolean;
  pushRecommendations: boolean;
}

async function getUserNotificationPrefs(userId: string): Promise<UserNotifPrefs | null> {
  const cacheKey = `user:notif-prefs:${userId}`;
  try {
    const cached = await redis.get(cacheKey);
    if (cached) return JSON.parse(cached) as UserNotifPrefs;
  } catch {
    // ignore
  }
  try {
    const res = await fetch(`${AUTH_SERVICE_URL}/internal/users/${userId}/preferences`, {
      headers: { 'x-internal-token': getInternalServiceToken() },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { notifications?: UserNotifPrefs };
    if (data.notifications) {
      await redis.set(cacheKey, JSON.stringify(data.notifications), 'EX', 60).catch(() => {});
      return data.notifications;
    }
    return null;
  } catch {
    return null;
  }
}

function shouldSendPushForType(type: string, prefs: UserNotifPrefs | null): boolean {
  if (!prefs || type === 'system') return true;
  if (prefs.pauseAll) return false;
  if (type === 'like' || type === 'comment' || type === 'reply' || type === 'comment_like') return prefs.pushLikesComments;
  if (type === 'follow' || type === 'follow_request' || type === 'follow_accepted') return prefs.pushFollowersRequests;
  if (type === 'message' || type === 'call' || type === 'share') return prefs.pushMessagesCalls;
  if (type === 'live') return prefs.pushLiveVideo;
  return true;
}

export async function dispatchNotification(input: DispatchNotificationInput) {
  if (input.actorId && input.actorId === input.userId && input.type !== 'system') {
    return { skippedSelf: true };
  }

  let title = input.title || 'INFLIQ';
  let body = input.body;

  if (input.actorId && body.includes('{actor}')) {
    const summaries = await getUserSummaries(redis, [input.actorId]);
    const actor = summaries.get(input.actorId);
    const actorName = actor?.name || actor?.username || 'Someone';
    body = body.replace('{actor}', actorName);
    if (!input.title) title = actorName;
  }

  const record = await NotificationModel.create({
    user_id: input.userId,
    actor_id: input.actorId ?? null,
    type: input.type,
    title,
    body,
    target_type: input.targetType ?? null,
    target_id: input.targetId ?? null,
    data: input.data ?? {},
  });

  const [prefs, unreadCount] = await Promise.all([
    getUserNotificationPrefs(input.userId),
    NotificationModel.countUnread(input.userId),
  ]);

  if (!shouldSendPushForType(input.type, prefs)) {
    return { notification: record, push: { sent: 0, failed: 0, skipped: true, reason: 'user_preferences' } };
  }

  const pushResult = await sendPushToUser({
    userId: input.userId,
    title,
    body,
    badge: Math.max(unreadCount, 1),
    data: {
      notificationId: String(record.id),
      type: input.type,
      ...(input.targetType ? { targetType: input.targetType } : {}),
      ...(input.targetId ? { targetId: input.targetId } : {}),
      ...(input.actorId ? { actorId: input.actorId } : {}),
      ...(input.data || {}),
    },
  }).catch((err) => {
    logger.error('FCM push error (non-fatal; DB notification saved)', {
      userId: input.userId,
      error: err instanceof Error ? err.message : String(err),
    });
    return { sent: 0, failed: 0, skipped: true };
  });

  return { notification: record, push: pushResult };
}
