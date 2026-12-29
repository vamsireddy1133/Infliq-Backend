import crypto from 'crypto';
import { HttpError } from '@infliq/shared';
import { logger, redis } from '../config';
import { isSmtpConfigured, sendOtpEmail } from './emailService';

export type OtpPurpose = 'register' | 'reset_password' | 'login' | 'verify_contact';

const OTP_TTL_SECONDS = 300; // 5 minutes
const VERIFIED_TOKEN_TTL_SECONDS = 600; // 10 minutes
const OTP_COOLDOWN_SECONDS = 45;
const MAX_OTP_ATTEMPTS = 5;

function normalizeTarget(target: string): string {
  return target.trim().toLowerCase();
}

function otpKey(purpose: OtpPurpose, target: string): string {
  return `otp:${purpose}:${normalizeTarget(target)}`;
}

function otpAttemptsKey(purpose: OtpPurpose, target: string): string {
  return `otp:attempts:${purpose}:${normalizeTarget(target)}`;
}

function verifiedCodeKey(purpose: OtpPurpose, target: string): string {
  return `otp:verified-code:${purpose}:${normalizeTarget(target)}`;
}

function verifiedTokenKey(purpose: OtpPurpose, target: string, token: string): string {
  return `otp:verified-token:${purpose}:${normalizeTarget(target)}:${token}`;
}

function cooldownKey(purpose: OtpPurpose, target: string): string {
  return `otp:cooldown:${purpose}:${normalizeTarget(target)}`;
}

function hashOtp(code: string): string {
  return crypto.createHash('sha256').update(code).digest('hex');
}

export async function issueOtp(purpose: OtpPurpose, target: string): Promise<{ expiresInSeconds: number; devCode?: string }> {
  const norm = normalizeTarget(target);
  const inCooldown = await redis.get(cooldownKey(purpose, norm));
  if (inCooldown) {
    throw new HttpError(429, 'Please wait before requesting another code', 'OTP_COOLDOWN');
  }

  const isEmailTarget = norm.includes('@');
  const smtpReady = isEmailTarget && isSmtpConfigured();
  const staticOtp = process.env.STATIC_OTP_CODE?.trim();
  const code = smtpReady ? String(crypto.randomInt(100000, 999999)) : staticOtp || String(crypto.randomInt(100000, 999999));

  await redis.set(otpKey(purpose, norm), hashOtp(code), 'EX', OTP_TTL_SECONDS);
  await redis.set(otpAttemptsKey(purpose, norm), '0', 'EX', OTP_TTL_SECONDS);
  await redis.set(cooldownKey(purpose, norm), '1', 'EX', OTP_COOLDOWN_SECONDS);

  if (smtpReady) {
    try {
      await sendOtpEmail(norm, purpose, code);
    } catch (err) {
      logger.error('Failed to send OTP email via SMTP', {
        target: norm,
        purpose,
        error: err instanceof Error ? err.message : String(err),
      });
      throw new HttpError(502, 'Failed to send verification email. Please try again.', 'EMAIL_DELIVERY_FAILED');
    }
  } else {
    logger.info('OTP issued', { purpose, target: norm });
  }

  return {
    expiresInSeconds: OTP_TTL_SECONDS,
    ...(process.env.NODE_ENV !== 'production' && !smtpReady ? { devCode: code } : {}),
  };
}

/**
 * Verifies an OTP without breaking multi-step flows (/otp/verify -> /register or /reset-password):
 * - Uses atomic Redis INCR on attempts to prevent brute-force races.
 * - Issues a short-lived verificationToken AND stores a 10m verified-code proof so step 3 can pass either.
 */
export async function verifyOtpStep(purpose: OtpPurpose, target: string, code: string): Promise<{ verificationToken: string }> {
  const norm = normalizeTarget(target);
  const key = otpKey(purpose, norm);
  const attKey = otpAttemptsKey(purpose, norm);
  const storedHash = await redis.get(key);
  if (!storedHash) {
    throw new HttpError(400, 'Verification code expired or not found', 'OTP_INVALID');
  }

  const attempts = await redis.incr(attKey);
  if (attempts > MAX_OTP_ATTEMPTS) {
    await redis.del(key, attKey);
    throw new HttpError(429, 'Too many invalid attempts. Request a new code.', 'OTP_LOCKED');
  }

  const candidateHash = hashOtp(code.trim());
  if (storedHash !== candidateHash) {
    throw new HttpError(400, 'Invalid verification code', 'OTP_INVALID');
  }

  const verificationToken = crypto.randomBytes(24).toString('hex');
  await redis.del(key, attKey);
  await redis.set(verifiedCodeKey(purpose, norm), candidateHash, 'EX', VERIFIED_TOKEN_TTL_SECONDS);
  await redis.set(verifiedTokenKey(purpose, norm, verificationToken), '1', 'EX', VERIFIED_TOKEN_TTL_SECONDS);
  await redis.set(`otp:verified-ptr:${purpose}:${norm}`, verificationToken, 'EX', VERIFIED_TOKEN_TTL_SECONDS);
  return { verificationToken };
}

/**
 * Final consumption on /register, /reset-password, or /login/2fa/verify.
 * Accepts either a fresh OTP code, a code previously verified via /otp/verify, or a verificationToken.
 */
export async function verifyAndConsumeOtp(
  purpose: OtpPurpose,
  target: string,
  code?: string,
  verificationToken?: string
): Promise<void> {
  const norm = normalizeTarget(target);

  if (verificationToken) {
    const vKey = verifiedTokenKey(purpose, norm, verificationToken.trim());
    const ok = await redis.get(vKey);
    if (ok) {
      await redis.del(vKey, verifiedCodeKey(purpose, norm));
      return;
    }
    throw new HttpError(400, 'Verification token expired or invalid', 'OTP_INVALID');
  }

  if (!code) {
    throw new HttpError(400, 'Verification code is required', 'OTP_REQUIRED');
  }

  const candidateHash = hashOtp(code.trim());

  // 1. Check if this code was already verified in step 2 (/otp/verify)
  const vCodeKey = verifiedCodeKey(purpose, norm);
  const preVerifiedHash = await redis.get(vCodeKey);
  if (preVerifiedHash && preVerifiedHash === candidateHash) {
    const ptrKey = `otp:verified-ptr:${purpose}:${norm}`;
    const linkedToken = await redis.get(ptrKey);
    const keysToDel = [vCodeKey, ptrKey];
    if (linkedToken) keysToDel.push(verifiedTokenKey(purpose, norm, linkedToken));
    await redis.del(...keysToDel);
    return;
  }

  // 2. Otherwise verify against active OTP with atomic attempt increment
  const key = otpKey(purpose, norm);
  const attKey = otpAttemptsKey(purpose, norm);
  const storedHash = await redis.get(key);
  if (!storedHash) {
    throw new HttpError(400, 'Verification code expired or not found', 'OTP_INVALID');
  }

  const attempts = await redis.incr(attKey);
  if (attempts > MAX_OTP_ATTEMPTS) {
    await redis.del(key, attKey);
    throw new HttpError(429, 'Too many invalid attempts. Request a new code.', 'OTP_LOCKED');
  }

  if (storedHash !== candidateHash) {
    throw new HttpError(400, 'Invalid verification code', 'OTP_INVALID');
  }

  await redis.del(key, attKey);
}
