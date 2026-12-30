import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { HttpError } from '@infliq/shared';
import { logger } from '../config';

function ensureFirebaseApp(): App {
  const existing = getApps()[0];
  if (existing) return existing;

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
    throw new HttpError(503, 'Firebase Admin SDK is not configured on this server', 'FIREBASE_NOT_CONFIGURED');
  }

  const app = initializeApp({
    credential: cert(serviceAccount),
  });
  logger.info('Firebase Admin SDK initialized', { projectId: (serviceAccount as Record<string, unknown>).project_id });
  return app;
}

export interface VerifiedFirebasePhone {
  uid: string;
  phoneNumber: string;
  email?: string;
  emailVerified: boolean;
}

export async function verifyFirebasePhoneToken(idToken: string): Promise<VerifiedFirebasePhone> {
  const app = ensureFirebaseApp();
  try {
    const decoded = await getAuth(app).verifyIdToken(idToken);
    if (!decoded.phone_number) {
      throw new HttpError(400, 'Firebase token does not contain a verified phone number', 'PHONE_MISSING');
    }
    return {
      uid: decoded.uid,
      phoneNumber: decoded.phone_number,
      email: decoded.email,
      emailVerified: Boolean(decoded.email_verified),
    };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    logger.warn('Firebase ID token verification failed', { error: err instanceof Error ? err.message : String(err) });
    throw new HttpError(401, 'Invalid or expired Firebase ID token', 'FIREBASE_TOKEN_INVALID');
  }
}
