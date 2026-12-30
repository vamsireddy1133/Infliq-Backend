import crypto from 'crypto';
import { HttpError } from '@infliq/shared';
import { logger, redis } from '../config';
import { looksLikePhone, normalizePhone } from '../models/auth';
import { isSmtpConfigured, sendOtpEmail } from './emailService';

export type OtpPurpose = 'register' | 'reset_password' | 'login' | 'verify_contact';

const OTP_TTL_SECONDS = 300; // 5 minutes
const VERIFIED_TOKEN_TTL_SECONDS = 600; // 10 minutes
const OTP_COOLDOWN_SECONDS = 45;
const MAX_OTP_ATTEMPTS = 5;

export function normalizeOtpTarget(target: string): string {
  const trimmed = target.trim();
  if (looksLikePhone(trimmed)) {
    return normalizePhone(trimmed).toLowerCase();
  }
  return trimmed.toLowerCase();
}

function otpKey(purpose: OtpPurpose, target: string): string {
  return `otp:${purpose}:${normalizeOtpTarget(target)}`;
}

function otpAttemptsKey(purpose: OtpPurpose, target: string): string {
  return `otp:attempts:${purpose}:${normalizeOtpTarget(target)}`;
}

function verifiedCodeKey(purpose: OtpPurpose, target: string): string {
  return `otp:verified-code:${purpose}:${normalizeOtpTarget(target)}`;
}

function verifiedTokenKey(purpose: OtpPurpose, target: string, token: string): string {
  return `otp:verified-token:${purpose}:${normalizeOtpTarget(target)}:${token}`;
}

function cooldownKey(purpose: OtpPurpose, target: string): string {
  return `otp:cooldown:${purpose}:${normalizeOtpTarget(target)}`;
}

function aliasKey(purpose: OtpPurpose, alias: string): string {
  return `otp:alias:${purpose}:${normalizeOtpTarget(alias)}`;
}

function hashOtp(code: string): string {
  return crypto.createHash('sha256').update(code).digest('hex');
}

export async function setOtpAlias(purpose: OtpPurpose, alias: string, canonicalTarget: string): Promise<void> {
  const normAlias = normalizeOtpTarget(alias);
  const normCanonical = normalizeOtpTarget(canonicalTarget);
  if (!normAlias || !normCanonical || normAlias === normCanonical) return;
  await redis.set(aliasKey(purpose, normAlias), normCanonical, 'EX', VERIFIED_TOKEN_TTL_SECONDS);
}

export async function resolveOtpTarget(purpose: OtpPurpose, targetOrAlias: string): Promise<string> {
  const norm = normalizeOtpTarget(targetOrAlias);
  const mapped = await redis.get(aliasKey(purpose, norm)).catch(() => null);
  return mapped || norm;
}

export async function checkAndSetCooldown(purpose: OtpPurpose, keyIdentifier: string): Promise<void> {
  const cKey = cooldownKey(purpose, keyIdentifier);
  const ttl = await redis.ttl(cKey).catch(() => -2);
  if (ttl > 0) {
    throw new HttpError(429, `Please wait ${ttl}s before requesting another code`, 'OTP_COOLDOWN');
  }
  await redis.set(cKey, '1', 'EX', OTP_COOLDOWN_SECONDS);
}

export async function issueOtp(
  purpose: OtpPurpose,
  target: string,
  options?: { asyncEmail?: boolean; skipCooldown?: boolean }
): Promise<{ expiresInSeconds: number; canonicalTarget: string; channel: 'email' | 'phone'; devCode?: string }> {
  const norm = normalizeOtpTarget(target);
  if (!options?.skipCooldown) {
    const ttl = await redis.ttl(cooldownKey(purpose, norm)).catch(() => -2);
    if (ttl > 0) {
      throw new HttpError(429, `Please wait ${ttl}s before requesting another code`, 'OTP_COOLDOWN');
    }
  }

  const isEmailTarget = norm.includes('@');
  const channel: 'email' | 'phone' = isEmailTarget ? 'email' : 'phone';
  const smtpReady = isEmailTarget && isSmtpConfigured();
  const staticOtp = process.env.NODE_ENV !== 'production' ? process.env.STATIC_OTP_CODE?.trim() : '';
  const code = smtpReady ? String(crypto.randomInt(100000, 999999)) : staticOtp || String(crypto.randomInt(100000, 999999));

  await redis.set(otpKey(purpose, norm), hashOtp(code), 'EX', OTP_TTL_SECONDS);
  await redis.set(otpAttemptsKey(purpose, norm), '0', 'EX', OTP_TTL_SECONDS);
  await redis.set(cooldownKey(purpose, norm), '1', 'EX', OTP_COOLDOWN_SECONDS);

  if (smtpReady) {
    if (options?.asyncEmail) {
      // Constant-time non-blocking dispatch prevents timing side-channel on forgot-password
      void sendOtpEmail(norm, purpose, code).catch((err) => {
        logger.error('Async OTP email delivery failed via SMTP', {
          target: norm,
          purpose,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    } else {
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
    }
  } else {
    logger.info('OTP issued', { purpose, channel, target: norm });
  }

  return {
    expiresInSeconds: OTP_TTL_SECONDS,
    canonicalTarget: norm,
    channel,
    ...(process.env.NODE_ENV !== 'production' && !smtpReady ? { devCode: code } : {}),
  };
}

/**
 * Verifies an OTP without breaking multi-step flows (/otp/verify -> /register or /reset-password):
 * - Resolves alias targets (e.g. username or phone entered in forgot-password -> canonical OTP target).
 * - Uses atomic Redis INCR on attempts to prevent brute-force races.
 * - Issues a short-lived verificationToken AND stores a 10m verified-code proof so step 3 can pass either.
 */
export async function verifyOtpStep(
  purpose: OtpPurpose,
  target: string,
  code: string
): Promise<{ verificationToken: string; canonicalTarget: string; expiresInSeconds: number }> {
  const norm = await resolveOtpTarget(purpose, target);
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
  return { verificationToken, canonicalTarget: norm, expiresInSeconds: VERIFIED_TOKEN_TTL_SECONDS };
}

/**
 * Validates an OTP or verificationToken WITHOUT consuming it, so multi-step checks
 * (like ACCOUNT_SELECTION_REQUIRED or SAME_PASSWORD) don't force the user to re-request a code.
 */
export async function validateOtpWithoutConsuming(
  purpose: OtpPurpose,
  target: string,
  code?: string,
  verificationToken?: string
): Promise<string> {
  const norm = await resolveOtpTarget(purpose, target);

  if (verificationToken) {
    const vKey = verifiedTokenKey(purpose, norm, verificationToken.trim());
    const ok = await redis.get(vKey);
    if (ok) return norm;
    throw new HttpError(400, 'Verification token expired or invalid', 'OTP_INVALID');
  }

  if (!code) {
    throw new HttpError(400, 'Verification code is required', 'OTP_REQUIRED');
  }

  const candidateHash = hashOtp(code.trim());
  const vCodeKey = verifiedCodeKey(purpose, norm);
  const preVerifiedHash = await redis.get(vCodeKey);
  if (preVerifiedHash && preVerifiedHash === candidateHash) {
    return norm;
  }

  const key = otpKey(purpose, norm);
  const attKey = otpAttemptsKey(purpose, norm);
  const storedHash = await redis.get(key);
  if (!storedHash) {
    throw new HttpError(400, 'Verification code expired or not found', 'OTP_INVALID');
  }

  if (storedHash !== candidateHash) {
    const attempts = await redis.incr(attKey);
    if (attempts >= MAX_OTP_ATTEMPTS) {
      await redis.del(key, attKey);
      throw new HttpError(429, 'Too many invalid attempts. Request a new code.', 'OTP_LOCKED');
    }
    throw new HttpError(400, 'Invalid verification code', 'OTP_INVALID');
  }

  return norm;
}

/**
 * Final consumption on /register, /reset-password, /users/me contact change, or /login/2fa/verify.
 * Resolves aliases and accepts a fresh OTP code, a pre-verified code, or a verificationToken.
 */
export async function verifyAndConsumeOtp(
  purpose: OtpPurpose,
  target: string,
  code?: string,
  verificationToken?: string
): Promise<string> {
  const norm = await resolveOtpTarget(purpose, target);

  if (verificationToken) {
    const vKey = verifiedTokenKey(purpose, norm, verificationToken.trim());
    const ok = await redis.get(vKey);
    if (ok) {
      const ptrKey = `otp:verified-ptr:${purpose}:${norm}`;
      await redis.del(vKey, verifiedCodeKey(purpose, norm), ptrKey, cooldownKey(purpose, norm));
      return norm;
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
    const keysToDel = [vCodeKey, ptrKey, cooldownKey(purpose, norm)];
    if (linkedToken) keysToDel.push(verifiedTokenKey(purpose, norm, linkedToken));
    await redis.del(...keysToDel);
    return norm;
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

  await redis.del(key, attKey, cooldownKey(purpose, norm));
  return norm;
}
