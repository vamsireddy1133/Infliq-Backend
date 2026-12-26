import crypto from 'crypto';
import { HttpError } from '@infliq/shared';
import { logger, redis } from '../config';

export type OtpPurpose = 'register' | 'reset_password' | 'login' | 'verify_contact';

const OTP_TTL_SECONDS = 300; // 5 minutes
const OTP_COOLDOWN_SECONDS = 45;
const MAX_OTP_ATTEMPTS = 5;

function normalizeTarget(target: string): string {
  return target.trim().toLowerCase();
}

function otpKey(purpose: OtpPurpose, target: string): string {
  return `otp:${purpose}:${normalizeTarget(target)}`;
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

  const staticOtp = process.env.STATIC_OTP_CODE?.trim();
  const code = staticOtp || String(crypto.randomInt(100000, 999999));
  const payload = JSON.stringify({ hash: hashOtp(code), attempts: 0 });

  await redis.set(otpKey(purpose, norm), payload, 'EX', OTP_TTL_SECONDS);
  await redis.set(cooldownKey(purpose, norm), '1', 'EX', OTP_COOLDOWN_SECONDS);

  // In production, plug in Twilio SMS / AWS SES email delivery here.
  logger.info('OTP issued', { purpose, target: norm });

  return {
    expiresInSeconds: OTP_TTL_SECONDS,
    ...(process.env.NODE_ENV !== 'production' ? { devCode: code } : {}),
  };
}

export async function verifyAndConsumeOtp(purpose: OtpPurpose, target: string, code: string): Promise<void> {
  const norm = normalizeTarget(target);
  const key = otpKey(purpose, norm);
  const raw = await redis.get(key);
  if (!raw) {
    throw new HttpError(400, 'Verification code expired or not found', 'OTP_INVALID');
  }

  const parsed = JSON.parse(raw) as { hash: string; attempts: number };
  if (parsed.attempts >= MAX_OTP_ATTEMPTS) {
    await redis.del(key);
    throw new HttpError(429, 'Too many invalid attempts. Request a new code.', 'OTP_LOCKED');
  }

  if (parsed.hash !== hashOtp(code.trim())) {
    parsed.attempts += 1;
    const ttl = await redis.ttl(key);
    await redis.set(key, JSON.stringify(parsed), 'EX', Math.max(ttl, 30));
    throw new HttpError(400, 'Invalid verification code', 'OTP_INVALID');
  }

  await redis.del(key);
}
