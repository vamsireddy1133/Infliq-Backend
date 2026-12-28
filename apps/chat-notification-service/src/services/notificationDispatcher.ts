import { getUserSummaries } from '@infliq/shared';
import { logger, redis } from '../config';
import { NotificationModel } from '../models/notification';
import { sendPushToUser } from './fcmService';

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

export async function dispatchNotification(input: DispatchNotificationInput) {
  // Never notify a user about their own action (except explicit test/system notifications)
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

  const pushResult = await sendPushToUser({
    userId: input.userId,
    title,
    body,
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
