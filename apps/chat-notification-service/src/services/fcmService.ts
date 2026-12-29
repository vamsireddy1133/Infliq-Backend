import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { logger } from '../config';
import { NotificationModel } from '../models/notification';

let cachedApp: App | null = null;
let initFailedLogged = false;

function getFirebaseApp(): App | null {
  if (cachedApp) return cachedApp;
  const existing = getApps()[0];
  if (existing) {
    cachedApp = existing;
    return existing;
  }

  let serviceAccount: ServiceAccount | null = null;
  const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_B64?.trim();
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();

  if (b64) {
    try {
      serviceAccount = JSON.parse(Buffer.from(b64, 'base64').toString('utf8')) as ServiceAccount;
    } catch (err) {
      logger.error('Failed to parse FIREBASE_SERVICE_ACCOUNT_B64', { error: err instanceof Error ? err.message : String(err) });
    }
  } else if (raw) {
    try {
      serviceAccount = JSON.parse(raw) as ServiceAccount;
    } catch (err) {
      logger.error('Failed to parse FIREBASE_SERVICE_ACCOUNT_JSON', { error: err instanceof Error ? err.message : String(err) });
    }
  }

  if (!serviceAccount) {
    if (!initFailedLogged) {
      logger.warn('Firebase Admin SDK not configured; FCM push delivery disabled (DB notifications still active)');
      initFailedLogged = true;
    }
    return null;
  }

  cachedApp = initializeApp({ credential: cert(serviceAccount) });
  logger.info('Firebase Admin Messaging initialized', { projectId: (serviceAccount as Record<string, unknown>).project_id });
  return cachedApp;
}

export async function sendPushToUser(params: {
  userId: string;
  title: string;
  body: string;
  badge?: number;
  data?: Record<string, string>;
}): Promise<{ sent: number; failed: number; skipped: boolean }> {
  const app = getFirebaseApp();
  if (!app) return { sent: 0, failed: 0, skipped: true };

  const devices = await NotificationModel.listDeviceTokens(params.userId);
  if (devices.length === 0) return { sent: 0, failed: 0, skipped: true };

  const tokens = devices.map((d) => d.token);
  const stringData: Record<string, string> = {};
  for (const [k, v] of Object.entries(params.data || {})) {
    stringData[k] = String(v);
  }

  const response = await getMessaging(app).sendEachForMulticast({
    tokens,
    notification: {
      title: params.title,
      body: params.body,
    },
    data: stringData,
    android: {
      priority: 'high',
      notification: {
        channelId: 'infliq_default',
        sound: 'default',
      },
    },
    apns: {
      payload: {
        aps: {
          sound: 'default',
          badge: params.badge ?? 1,
        },
      },
    },
  });

  // Auto-clean dead / unregistered device tokens
  const staleTokens: string[] = [];
  response.responses.forEach((res, idx) => {
    if (!res.success && res.error) {
      const code = res.error.code || '';
      if (
        code === 'messaging/registration-token-not-registered' ||
        code === 'messaging/invalid-registration-token'
      ) {
        staleTokens.push(tokens[idx]);
      }
    }
  });
  if (staleTokens.length > 0) {
    await NotificationModel.removeStaleTokens(staleTokens).catch(() => {});
  }

  logger.info('FCM push dispatched', {
    userId: params.userId,
    sent: response.successCount,
    failed: response.failureCount,
    cleaned: staleTokens.length,
  });

  return { sent: response.successCount, failed: response.failureCount, skipped: false };
}
