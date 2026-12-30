import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import {
  getRefreshJwtSecret,
  HttpError,
  revokeAccessTokenJti,
  revokeAllUserAccessTokens,
  revokeSessionAccess,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  type JwtUserPayload,
} from '@infliq/shared';
import { db, logger, redis } from '../config';
import {
  AuthModel,
  checkUsernameSchema,
  forgotPasswordSchema,
  hashToken,
  loginSchema,
  looksLikePhone,
  maskContact,
  MAX_ACCOUNTS_PER_CONTACT,
  normalizePhone,
  registerSchema,
  resetPasswordSchema,
  selectAccountSchema,
  sendOtpSchema,
  strongPasswordValidator,
  usernameValidator,
  verify2faLoginSchema,
  verifyOtpSchema,
} from '../models/auth';
import { ProfileModel, toUserSummary } from '../models/profile';
import {
  checkAndSetCooldown,
  issueOtp,
  setOtpAlias,
  validateOtpWithoutConsuming,
  verifyAndConsumeOtp,
  verifyOtpStep,
} from '../services/otpService';
import { sendSecurityAlertEmail, sendWelcomeEmail } from '../services/emailService';
import { verifyFirebasePhoneToken } from '../services/firebaseAuthService';
import { syncUserSummaryCache } from '../services/userCacheService';
import { z } from 'zod';

function extractClientIp(req: Request): string {
  const xff = req.headers['x-forwarded-for'];
  const rawXff = Array.isArray(xff) ? xff[0] : xff;
  if (rawXff) {
    const first = rawXff.split(',')[0]?.trim();
    if (first) return first.replace(/^::ffff:/, '').slice(0, 64);
  }
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim().replace(/^::ffff:/, '').slice(0, 64);
  }
  return String(req.ip || req.socket.remoteAddress || '').replace(/^::ffff:/, '').slice(0, 64);
}

function getClientMeta(req: Request, body?: { deviceName?: string; deviceType?: string }) {
  return {
    deviceName: body?.deviceName || String(req.headers['x-device-name'] || 'Browser / App').slice(0, 120),
    deviceType: body?.deviceType || String(req.headers['x-device-type'] || 'web').slice(0, 24),
    ipAddress: extractClientIp(req),
    userAgent: String(req.headers['user-agent'] || '').slice(0, 400),
  };
}

function toAccountPickerItem(u: Record<string, unknown>) {
  return {
    id: String(u.id),
    username: String(u.username),
    name: String(u.name || ''),
    avatar: u.avatar ? String(u.avatar) : null,
    isVerified: Boolean(u.is_verified) && u.show_verified_badge !== false,
  };
}

function pickRecoveryTarget(user: Record<string, unknown>, inputIdentifier: string): string | null {
  const trimmed = inputIdentifier.trim();
  const userEmail = user.email ? String(user.email).trim().toLowerCase() : null;
  const userPhone = user.phone ? normalizePhone(String(user.phone)) : null;

  // Respect the channel the user explicitly entered
  if (looksLikePhone(trimmed) && userPhone) return userPhone;
  if (trimmed.includes('@') && userEmail) return userEmail;

  // Otherwise (username), prefer verified contact channel first
  if (userEmail && user.email_verified) return userEmail;
  if (userPhone && user.phone_verified) return userPhone;
  return userEmail || userPhone || null;
}

async function issueSessionAndTokens(
  user: Record<string, unknown>,
  rememberMe: boolean,
  meta: { deviceName: string; deviceType: string; ipAddress: string; userAgent: string }
) {
  const summary = toUserSummary(user);
  await syncUserSummaryCache(summary);

  const ttlDays = rememberMe ? 30 : 7;
  const refreshExp = rememberMe ? '30d' : '7d';
  const basePayload = {
    sub: summary.id,
    username: summary.username,
    role: String(user.role || 'user') as JwtUserPayload['role'],
  };
  const refreshToken = signRefreshToken(basePayload, refreshExp);
  const session = await AuthModel.saveSession({
    userId: summary.id,
    tokenHash: hashToken(refreshToken),
    expiresAt: new Date(Date.now() + ttlDays * 86400 * 1000),
    ...meta,
  });
  const accessToken = signAccessToken({ ...basePayload, sid: String(session.id) });

  return { summary, sessionId: String(session.id), accessToken, refreshToken };
}

// Constant-time dummy bcrypt hash so missing-user login checks take identical time
const DUMMY_BCRYPT_HASH = '$2a$12$C6UzMDM.H6dfI/f/IKxGhu6fO1a8nG0q7Y/e0p5.6b5g6/h5i6j7K';

async function recordSecurityEmailEvent(
  userId: string,
  eventType: string,
  subject: string,
  recipient: string | null,
  alertBody?: string
) {
  if (!recipient) return;
  await db('security_emails')
    .insert({ user_id: userId, event_type: eventType, subject, recipient })
    .catch(() => {});
  if (alertBody && recipient.includes('@')) {
    void sendSecurityAlertEmail(recipient, subject, alertBody).catch((err) => {
      logger.warn('Failed to send security alert email', {
        userId,
        eventType,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }
}

async function restoreIfPendingOrDeactivated(user: Record<string, unknown>) {
  if (user.account_status === 'deactivated' || user.account_status === 'pending_deletion') {
    await ProfileModel.updateProfile(String(user.id), { account_status: 'active', deactivated_at: null });
    if (user.account_status === 'pending_deletion') {
      await db('account_deletion_requests')
        .where({ user_id: String(user.id), status: 'scheduled' })
        .update({ status: 'cancelled' })
        .catch(() => {});
    }
    user.account_status = 'active';
  }
}

async function completeUserLogin(
  user: Record<string, unknown>,
  rememberMe: boolean,
  meta: { deviceName: string; deviceType: string; ipAddress: string; userAgent: string },
  res: Response,
  extra: Record<string, unknown> = {}
) {
  if (user.account_status === 'deleted') {
    throw new HttpError(403, 'This account has been deleted', 'ACCOUNT_DELETED');
  }
  if (user.account_status === 'banned' || user.account_status === 'suspended') {
    throw new HttpError(403, `Account is ${user.account_status}`, 'ACCOUNT_RESTRICTED');
  }

  const wasPendingDeletion = user.account_status === 'pending_deletion';
  await restoreIfPendingOrDeactivated(user);

  // Enforce 2FA challenge instead of issuing active tokens when two_factor_enabled is true
  if (user.two_factor_enabled) {
    const target = pickRecoveryTarget(user, String(user.username || ''));
    if (!target) {
      throw new HttpError(400, 'No verified recovery email or phone available for 2FA', 'MFA_TARGET_MISSING');
    }
    await issueOtp('login', target);
    const challengeToken = crypto.randomBytes(24).toString('hex');
    await redis.set(
      `mfa:challenge:${challengeToken}`,
      JSON.stringify({ userId: String(user.id), target, rememberMe, meta }),
      'EX',
      300
    );
    res.json({
      success: true,
      ...extra,
      twoFactorRequired: true,
      challengeToken,
      targetHint: target.includes('@') ? 'email' : 'phone',
      maskedTarget: maskContact(target),
      message: 'Two-factor verification code sent (or enter a 2FA recovery code)',
    });
    return;
  }

  const issued = await issueSessionAndTokens(user, rememberMe, meta);
  if (user.login_alerts_enabled) {
    void recordSecurityEmailEvent(
      String(user.id),
      'login_alert',
      `New sign-in from ${meta.deviceName}`,
      (user.email as string) || (user.phone as string) || null
    );
  }
  res.json({
    success: true,
    ...extra,
    user: issued.summary,
    sessionId: issued.sessionId,
    twoFactorRequired: false,
    ...(wasPendingDeletion ? { restoredFromPendingDeletion: true } : {}),
    accessToken: issued.accessToken,
    refreshToken: issued.refreshToken,
  });
}

export const authController = {
  async checkUsername(req: Request, res: Response, next: NextFunction) {
    try {
      const raw = String(req.query.username || '').trim();
      const parsed = checkUsernameSchema.safeParse(raw);
      if (!parsed.success) {
        return res.json({
          success: true,
          username: raw.toLowerCase(),
          valid: false,
          available: false,
          reason: parsed.error.issues[0]?.message || 'Invalid username format',
          suggestions: [],
        });
      }

      const username = parsed.data.toLowerCase();
      const base = username.slice(0, 28);
      const rand2a = Math.floor(10 + Math.random() * 89);
      const rand2b = Math.floor(10 + Math.random() * 89);
      const rand3 = Math.floor(100 + Math.random() * 899);
      const year = new Date().getFullYear().toString().slice(-2);
      const candidates = [
        username,
        `${base}_${rand2a}`,
        `${base}.${rand2b}`,
        `${base}${rand3}`,
        `${base}_official`,
        `the_${base}`.slice(0, 40),
        `its_${base}`.slice(0, 40),
        `${base}_${year}`,
        `real_${base}`.slice(0, 40),
        `${base}.hq`.slice(0, 40),
      ];

      const taken = await AuthModel.findExistingUsernames(candidates);
      const available = !taken.has(username);
      const suggestions = Array.from(new Set(candidates.slice(1).filter((c) => !taken.has(c)))).slice(0, 5);

      res.json({
        success: true,
        username,
        valid: true,
        available,
        ...(available ? {} : { reason: 'Username is already taken' }),
        suggestions,
      });
    } catch (err) {
      next(err);
    }
  },

  async sendOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { target, purpose } = sendOtpSchema.parse(req.body);
      const result = await issueOtp(purpose, target);
      res.json({
        success: true,
        message: 'Verification code sent',
        channel: result.channel,
        maskedTarget: maskContact(result.canonicalTarget),
        expiresInSeconds: result.expiresInSeconds,
        ...(result.devCode ? { devCode: result.devCode } : {}),
      });
    } catch (err) {
      next(err);
    }
  },

  async verifyOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { target, purpose, code } = verifyOtpSchema.parse(req.body);
      const { verificationToken, canonicalTarget, expiresInSeconds } = await verifyOtpStep(purpose, target, code);

      // SECURITY GUARD: Only return linked accounts AFTER OTP verification succeeds
      let accounts: Array<ReturnType<typeof toAccountPickerItem>> | undefined;
      if (purpose === 'reset_password') {
        const linked = (await AuthModel.findAllByContact(canonicalTarget)) as Array<Record<string, unknown>>;
        const active = linked.filter((u) => u.account_status !== 'banned' && u.account_status !== 'suspended');
        accounts = active.map(toAccountPickerItem);
      }

      res.json({
        success: true,
        verified: true,
        verificationToken,
        expiresInSeconds,
        ...(accounts ? { accounts } : {}),
      });
    } catch (err) {
      next(err);
    }
  },

  async register(req: Request, res: Response, next: NextFunction) {
    try {
      const data = registerSchema.parse(req.body);
      const normalizedEmail = data.email ? data.email.trim().toLowerCase() : undefined;
      const rawPhone = data.phone ? data.phone.trim() : undefined;
      let normalizedPhone = rawPhone ? normalizePhone(rawPhone) : undefined;
      const normalizedUsername = data.username.trim().toLowerCase();

      // Multi-account rule: username is globally unique; email & phone allow up to 5 accounts each
      const usernameTaken = await AuthModel.findByUsername(normalizedUsername);
      if (usernameTaken) {
        throw new HttpError(409, 'Username is already taken', 'CONFLICT');
      }
      if (normalizedEmail) {
        const emailCount = await AuthModel.countByEmail(normalizedEmail);
        if (emailCount >= MAX_ACCOUNTS_PER_CONTACT) {
          throw new HttpError(
            409,
            `Maximum ${MAX_ACCOUNTS_PER_CONTACT} accounts allowed per email address`,
            'ACCOUNT_LIMIT_REACHED'
          );
        }
      }

      let phoneVerified = false;
      let emailVerified = false;
      let savedEmail: string | null = normalizedEmail || null;
      let savedPhone: string | null = normalizedPhone || null;
      let emailVerificationRequired = false;

      if (data.firebaseIdToken) {
        // Real-time Firebase Phone Auth verification
        const fb = await verifyFirebasePhoneToken(data.firebaseIdToken);
        const fbPhone = normalizePhone(fb.phoneNumber);
        if (normalizedPhone && fbPhone !== normalizedPhone) {
          throw new HttpError(400, 'Phone number does not match Firebase verification token', 'PHONE_MISMATCH');
        }
        savedPhone = fbPhone;
        phoneVerified = true;
        // Keep submitted email on registration even when not verified via email OTP
        savedEmail = normalizedEmail || (fb.email ? fb.email.trim().toLowerCase() : null);
        emailVerified = Boolean(fb.email && fb.emailVerified && savedEmail === fb.email.trim().toLowerCase());
      }

      if (savedPhone && phoneVerified) {
        const phoneCount = await AuthModel.countByPhone(savedPhone);
        if (phoneCount >= MAX_ACCOUNTS_PER_CONTACT) {
          throw new HttpError(
            409,
            `Maximum ${MAX_ACCOUNTS_PER_CONTACT} accounts allowed per phone number`,
            'ACCOUNT_LIMIT_REACHED'
          );
        }
      }

      if (!data.firebaseIdToken) {
        // Verify whichever contact owns the OTP and ONLY persist that verified contact
        if (normalizedPhone) {
          try {
            await verifyAndConsumeOtp('register', normalizedPhone, data.otp, data.verificationToken);
            phoneVerified = true;
            savedPhone = normalizedPhone;
            savedEmail = null;
            emailVerified = false;
          } catch (err) {
            if (normalizedEmail) {
              await verifyAndConsumeOtp('register', normalizedEmail, data.otp, data.verificationToken);
              emailVerified = true;
              savedEmail = normalizedEmail;
              savedPhone = null; // Never persist an unproven mobile number
              phoneVerified = false;
            } else {
              throw err;
            }
          }
        } else if (normalizedEmail) {
          await verifyAndConsumeOtp('register', normalizedEmail, data.otp, data.verificationToken);
          emailVerified = true;
          savedEmail = normalizedEmail;
          savedPhone = null;
          phoneVerified = false;
        }
      }

      const passwordHash = await bcrypt.hash(data.password, 12);
      const user = await AuthModel.createUser({
        username: normalizedUsername,
        email: savedEmail,
        phone: savedPhone,
        password_hash: passwordHash,
        name: data.name || normalizedUsername,
        phone_verified: phoneVerified,
        email_verified: emailVerified,
      });

      const meta = getClientMeta(req, data);
      const issued = await issueSessionAndTokens(user, true, meta);

      if (savedEmail) {
        void sendWelcomeEmail(savedEmail, String(user.name || normalizedUsername), normalizedUsername).catch((err) =>
          logger.warn('Failed to send welcome email on register', {
            userId: user.id,
            error: err instanceof Error ? err.message : String(err),
          })
        );
      }

      res.status(201).json({
        success: true,
        user: issued.summary,
        sessionId: issued.sessionId,
        accessToken: issued.accessToken,
        refreshToken: issued.refreshToken,
        ...(emailVerificationRequired
          ? {
              emailVerificationRequired: true,
              message: 'Account created with verified phone. Verify your email in Settings to link it.',
            }
          : {}),
      });
    } catch (err) {
      next(err);
    }
  },

  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const data = loginSchema.parse(req.body);
      const failKey = `login:fail:${data.identifier.trim().toLowerCase()}`;
      const fails = Number((await redis.get(failKey).catch(() => '0')) || 0);
      if (fails >= 10) {
        throw new HttpError(429, 'Too many failed login attempts. Please try again in 15 minutes.', 'ACCOUNT_LOCKED');
      }

      const candidates = (await AuthModel.findAllByIdentifier(data.identifier)) as Array<Record<string, unknown>>;
      if (candidates.length === 0) {
        // Constant-time dummy bcrypt prevents timing oracle for unknown accounts
        await bcrypt.compare(data.password, DUMMY_BCRYPT_HASH);
        const nextFails = await redis.incr(failKey).catch(() => 1);
        if (nextFails === 1) await redis.expire(failKey, 900).catch(() => {});
        throw new HttpError(401, 'Invalid credentials', 'INVALID_CREDENTIALS');
      }

      const matched: Array<Record<string, unknown>> = [];
      for (const candidate of candidates) {
        const ok = await bcrypt.compare(data.password, String(candidate.password_hash || DUMMY_BCRYPT_HASH));
        if (ok) matched.push(candidate);
      }

      if (matched.length === 0) {
        const nextFails = await redis.incr(failKey).catch(() => 1);
        if (nextFails === 1) await redis.expire(failKey, 900).catch(() => {});
        throw new HttpError(401, 'Invalid credentials', 'INVALID_CREDENTIALS');
      }
      await redis.del(failKey).catch(() => {});

      const meta = getClientMeta(req, data);

      if (matched.length === 1) {
        await completeUserLogin(matched[0], data.rememberMe, meta, res);
        return;
      }

      // Multiple accounts share this email/phone AND matched the password -> return account picker
      const activeMatched = matched.filter((u) => u.account_status !== 'banned' && u.account_status !== 'suspended');
      if (activeMatched.length === 0) {
        throw new HttpError(403, `Account is ${matched[0].account_status}`, 'ACCOUNT_RESTRICTED');
      }
      if (activeMatched.length === 1) {
        await completeUserLogin(activeMatched[0], data.rememberMe, meta, res);
        return;
      }

      const selectionToken = crypto.randomBytes(24).toString('hex');
      await redis.set(
        `login:select:${selectionToken}`,
        JSON.stringify({
          userIds: activeMatched.map((u) => String(u.id)),
          rememberMe: data.rememberMe,
          meta,
        }),
        'EX',
        300
      );

      res.json({
        success: true,
        accountSelectionRequired: true,
        selectionToken,
        expiresInSeconds: 300,
        accounts: activeMatched.map(toAccountPickerItem),
      });
    } catch (err) {
      next(err);
    }
  },

  async selectAccountLogin(req: Request, res: Response, next: NextFunction) {
    try {
      const { selectionToken, userId } = selectAccountSchema.parse(req.body);
      const key = `login:select:${selectionToken}`;
      const raw = await redis.get(key);
      if (!raw) {
        throw new HttpError(401, 'Account selection session expired or invalid', 'SELECTION_EXPIRED');
      }

      const payload = JSON.parse(raw) as {
        userIds: string[];
        rememberMe: boolean;
        meta: { deviceName: string; deviceType: string; ipAddress: string; userAgent: string };
      };

      if (!payload.userIds.includes(userId)) {
        throw new HttpError(403, 'Selected account is not part of this login session', 'FORBIDDEN');
      }

      await redis.del(key);
      const user = await ProfileModel.findById(userId);
      if (!user) throw new HttpError(404, 'Account not found', 'NOT_FOUND');

      await completeUserLogin(user, payload.rememberMe, payload.meta, res);
    } catch (err) {
      next(err);
    }
  },

  async verify2faLogin(req: Request, res: Response, next: NextFunction) {
    try {
      const { challengeToken, code } = verify2faLoginSchema.parse(req.body);
      const key = `mfa:challenge:${challengeToken}`;
      const raw = await redis.get(key);
      if (!raw) throw new HttpError(401, '2FA challenge expired or invalid', 'MFA_EXPIRED');

      const challenge = JSON.parse(raw) as {
        userId: string;
        target: string;
        rememberMe: boolean;
        meta: { deviceName: string; deviceType: string; ipAddress: string; userAgent: string };
      };

      const normalizedCode = code.trim().toUpperCase();
      // Support 9-char recovery codes (XXXX-XXXX) as well as 6-digit OTPs
      if (/^[A-F0-9]{4}-[A-F0-9]{4}$/.test(normalizedCode)) {
        const [matched] = await db('two_factor_recovery_codes')
          .where({ user_id: challenge.userId, code_hash: hashToken(normalizedCode), used: false })
          .update({ used: true })
          .returning('id');
        if (!matched) {
          throw new HttpError(400, 'Invalid or already used 2FA recovery code', 'INVALID_RECOVERY_CODE');
        }
      } else {
        await verifyAndConsumeOtp('login', challenge.target, code);
      }

      await redis.del(key);

      const user = await ProfileModel.findById(challenge.userId);
      if (!user || user.account_status === 'banned' || user.account_status === 'suspended') {
        throw new HttpError(403, 'Account unavailable', 'ACCOUNT_RESTRICTED');
      }

      const issued = await issueSessionAndTokens(user, challenge.rememberMe, challenge.meta);
      void recordSecurityEmailEvent(
        String(user.id),
        'login_2fa_verified',
        `New 2FA sign-in from ${challenge.meta.deviceName}`,
        user.email || user.phone || null
      );
      res.json({
        success: true,
        user: issued.summary,
        sessionId: issued.sessionId,
        twoFactorRequired: false,
        accessToken: issued.accessToken,
        refreshToken: issued.refreshToken,
      });
    } catch (err) {
      next(err);
    }
  },

  async forgotPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { identifier } = forgotPasswordSchema.parse(req.body);
      const trimmed = identifier.trim();

      // Enforce 45s cooldown BEFORE user lookup so both existing and unknown identifiers return 429 cleanly
      await checkAndSetCooldown('reset_password', trimmed);

      const candidates = (await AuthModel.findAllByIdentifier(trimmed)) as Array<Record<string, unknown>>;
      const activeUsers = candidates.filter((u) => u.account_status !== 'banned' && u.account_status !== 'suspended');

      if (activeUsers.length > 0) {
        const canonicalTarget = pickRecoveryTarget(activeUsers[0], trimmed);
        if (canonicalTarget) {
          // Bind alias(es) so Step 2 (/otp/verify) & Step 3 (/reset-password) work with username, phone, OR email
          await setOtpAlias('reset_password', trimmed, canonicalTarget);
          for (const u of activeUsers) {
            if (u.username) await setOtpAlias('reset_password', String(u.username), canonicalTarget);
          }
          // Non-blocking async SMTP dispatch prevents timing side-channel
          await issueOtp('reset_password', canonicalTarget, { asyncEmail: true, skipCooldown: true });
        }
      }

      // Uniform response prevents account enumeration; only echo maskedTarget if caller typed an email/phone directly
      const isDirectEmail = trimmed.includes('@');
      const isDirectPhone = looksLikePhone(trimmed);
      res.json({
        success: true,
        message: 'If an account matches, a verification code has been sent.',
        expiresInSeconds: 300,
        ...(isDirectEmail || isDirectPhone
          ? {
              channel: isDirectEmail ? 'email' : 'phone',
              maskedTarget: maskContact(trimmed),
            }
          : {}),
      });
    } catch (err) {
      next(err);
    }
  },

  async resetPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { identifier, userId, code, verificationToken, firebaseIdToken, newPassword } = resetPasswordSchema.parse(
        req.body
      );

      // Step 1: Validate OTP/token WITHOUT consuming it yet (so ACCOUNT_SELECTION_REQUIRED or SAME_PASSWORD don't burn the code)
      let verifiedContact: string;
      if (firebaseIdToken) {
        const { phoneNumber } = await verifyFirebasePhoneToken(firebaseIdToken);
        verifiedContact = normalizePhone(phoneNumber);
      } else {
        verifiedContact = await validateOtpWithoutConsuming('reset_password', identifier, code, verificationToken);
      }

      // Find all accounts legitimately owned by the verified contact (or matching username if username reset)
      const byContact = (await AuthModel.findAllByContact(verifiedContact)) as Array<Record<string, unknown>>;
      const byIdentifier = (await AuthModel.findAllByIdentifier(identifier)) as Array<Record<string, unknown>>;
      const ownedMap = new Map<string, Record<string, unknown>>();
      for (const u of byContact) ownedMap.set(String(u.id), u);
      if (ownedMap.size === 0) {
        for (const u of byIdentifier) ownedMap.set(String(u.id), u);
      }
      const ownedUsers = Array.from(ownedMap.values());
      if (ownedUsers.length === 0) {
        throw new HttpError(400, 'Invalid reset request', 'BAD_REQUEST');
      }

      const activeUsers = ownedUsers.filter((u) => u.account_status !== 'banned' && u.account_status !== 'suspended');
      if (activeUsers.length === 0) {
        throw new HttpError(403, `Account is ${ownedUsers[0].account_status}`, 'ACCOUNT_RESTRICTED');
      }

      const trimmedId = identifier.trim();
      const isDirectUsername = !trimmedId.includes('@') && !looksLikePhone(trimmedId);
      const exactUsernameMatch = isDirectUsername
        ? activeUsers.find((u) => String(u.username || '').toLowerCase() === trimmedId.toLowerCase())
        : undefined;

      let targetUser: Record<string, unknown> | undefined;
      if (userId) {
        targetUser = activeUsers.find((u) => String(u.id) === userId);
        if (!targetUser) {
          throw new HttpError(403, 'Selected account does not belong to this verified contact', 'FORBIDDEN');
        }
      } else if (isDirectUsername) {
        // When a username was explicitly typed, NEVER fall back to a different account sharing the same contact
        if (!exactUsernameMatch) {
          throw new HttpError(403, 'Reset code does not match the requested username', 'FORBIDDEN');
        }
        targetUser = exactUsernameMatch;
      } else if (activeUsers.length === 1) {
        targetUser = activeUsers[0];
      } else {
        // Return linked accounts (safe: OTP or Firebase phone token is ALREADY verified) without consuming OTP
        res.status(400).json({
          success: false,
          code: 'ACCOUNT_SELECTION_REQUIRED',
          error: 'Multiple accounts are linked to this contact. Please select an account and pass userId.',
          accounts: activeUsers.map(toAccountPickerItem),
        });
        return;
      }

      // Reject reusing the exact same current password (without burning the OTP)
      const sameAsOld = await bcrypt.compare(newPassword, String(targetUser.password_hash || DUMMY_BCRYPT_HASH));
      if (sameAsOld) {
        throw new HttpError(400, 'Choose a different password than your current password', 'SAME_PASSWORD');
      }

      // Now consume the OTP/token only once all checks pass
      if (!firebaseIdToken) {
        await verifyAndConsumeOtp('reset_password', identifier, code, verificationToken);
      }

      const passwordHash = await bcrypt.hash(newPassword, 12);
      const targetId = String(targetUser.id);
      await ProfileModel.updateProfile(targetId, { password_hash: passwordHash });
      await AuthModel.revokeAllUserSessions(targetId);
      await revokeAllUserAccessTokens(redis, targetId);

      void recordSecurityEmailEvent(
        targetId,
        'password_reset',
        'Your INFLIQ password was changed',
        (targetUser.email as string) || (targetUser.phone as string) || null,
        `The password for your INFLIQ account @${targetUser.username} was just reset, and all previous sessions have been signed out.`
      );

      res.json({
        success: true,
        userId: targetId,
        username: String(targetUser.username),
        message: 'Password reset successfully',
      });
    } catch (err) {
      next(err);
    }
  },

  async refresh(req: Request, res: Response, next: NextFunction) {
    try {
      const refreshToken = String(req.body?.refreshToken || '');
      if (!refreshToken) throw new HttpError(400, 'Missing refreshToken', 'BAD_REQUEST');

      let decoded: JwtUserPayload;
      try {
        decoded = jwt.verify(refreshToken, getRefreshJwtSecret(), { algorithms: ['HS256'] }) as JwtUserPayload;
      } catch {
        throw new HttpError(401, 'Invalid or expired refresh token', 'UNAUTHORIZED');
      }
      if (decoded.type !== 'refresh') {
        throw new HttpError(401, 'Invalid token type', 'UNAUTHORIZED');
      }

      const tokenHash = hashToken(refreshToken);
      const graceKey = `refresh:grace:${tokenHash}`;
      const usedKey = `refresh:used:${tokenHash}`;

      // 8-second grace window handles concurrent 401 refresh storms cleanly without nuclear logout
      const graceCached = await redis.get(graceKey).catch(() => null);
      if (graceCached) {
        const cached = JSON.parse(graceCached) as { sessionId: string; accessToken: string; refreshToken: string };
        res.json({ success: true, ...cached });
        return;
      }

      const user = await ProfileModel.findById(decoded.sub);
      if (!user || user.account_status !== 'active') {
        throw new HttpError(403, 'Account unavailable', 'ACCOUNT_RESTRICTED');
      }

      // Pre-compute the new refresh token with remaining TTL (will match DB expires_at)
      const remainingExpSec = decoded.exp
        ? Math.max(60, decoded.exp - Math.floor(Date.now() / 1000))
        : 30 * 86400;
      const basePayload = {
        sub: String(user.id),
        username: String(user.username),
        role: String(user.role || 'user') as JwtUserPayload['role'],
      };
      const refreshExp = remainingExpSec > 8 * 86400 ? '30d' : '7d';
      const newRefreshToken = signRefreshToken(basePayload, refreshExp);
      const newTokenHash = hashToken(newRefreshToken);

      // Atomic in-place rotation keeps the SAME session id, created_at, and expires_at
      const rotated = await AuthModel.rotateRefreshTokenAtomic(tokenHash, newTokenHash, {
        ipAddress: extractClientIp(req),
        userAgent: String(req.headers['user-agent'] || '').slice(0, 400),
      });

      if (!rotated) {
        // Wait briefly for an in-flight concurrent request to populate the 8s grace cache
        for (const delayMs of [60, 120, 200]) {
          await new Promise((r) => setTimeout(r, delayMs));
          const retryGrace = await redis.get(graceKey).catch(() => null);
          if (retryGrace) {
            const cached = JSON.parse(retryGrace) as { sessionId: string; accessToken: string; refreshToken: string };
            res.json({ success: true, ...cached });
            return;
          }
        }
        const reusedUserId = await redis.get(usedKey).catch(() => null);
        const existing = reusedUserId ? null : await AuthModel.findRefreshTokenAnyState(tokenHash);
        const compromisedUserId = reusedUserId || (existing && existing.revoked ? String(existing.user_id) : null);
        if (compromisedUserId) {
          await AuthModel.revokeAllUserSessions(compromisedUserId);
          await revokeAllUserAccessTokens(redis, compromisedUserId);
          throw new HttpError(401, 'Refresh token reuse detected. All sessions revoked.', 'TOKEN_REUSE_DETECTED');
        }
        throw new HttpError(401, 'Refresh token revoked or expired', 'UNAUTHORIZED');
      }

      const summary = toUserSummary(user);
      await syncUserSummaryCache(summary);
      const accessToken = signAccessToken({ ...basePayload, sid: String(rotated.id) });

      const responsePayload = {
        sessionId: String(rotated.id),
        accessToken,
        refreshToken: newRefreshToken,
      };
      await Promise.all([
        redis.set(graceKey, JSON.stringify(responsePayload), 'EX', 8).catch(() => {}),
        redis.set(usedKey, String(user.id), 'EX', Math.min(remainingExpSec, 30 * 86400)).catch(() => {}),
      ]);

      res.json({ success: true, ...responsePayload });
    } catch (err) {
      next(err);
    }
  },

  async logout(req: Request, res: Response, next: NextFunction) {
    try {
      const refreshToken = String(req.body?.refreshToken || '');
      if (refreshToken) {
        const revoked = await AuthModel.revokeRefreshTokenByHash(hashToken(refreshToken));
        if (revoked?.id) {
          await revokeSessionAccess(redis, String(revoked.id));
        }
      }
      const header = req.headers.authorization || '';
      const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
      if (bearer) {
        try {
          const decoded = verifyAccessToken(bearer);
          await revokeAccessTokenJti(redis, decoded.jti);
          if (decoded.sid) {
            await revokeSessionAccess(redis, decoded.sid);
            // Also revoke backing DB session even when refreshToken body was omitted
            await AuthModel.revokeSessionById(decoded.sid, decoded.sub);
          }
        } catch {
          // ignore expired access token on logout
        }
      }
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },

  async firebaseVerifyPhone(req: Request, res: Response, next: NextFunction) {
    try {
      const idToken = String(req.body?.idToken || '').trim();
      if (!idToken) throw new HttpError(400, 'Missing Firebase idToken', 'BAD_REQUEST');

      const { uid, phoneNumber, email, emailVerified: fbEmailVerified } = await verifyFirebasePhoneToken(idToken);
      const normalizedPhone = normalizePhone(phoneNumber);
      const existingUsers = (await AuthModel.findAllByContact(normalizedPhone)) as Array<Record<string, unknown>>;
      const wantsCreateNew = Boolean(req.body?.createNew);
      const meta = getClientMeta(req, req.body);

      if (existingUsers.length === 0 || wantsCreateNew) {
        if (existingUsers.length >= MAX_ACCOUNTS_PER_CONTACT) {
          throw new HttpError(
            409,
            `Maximum ${MAX_ACCOUNTS_PER_CONTACT} accounts allowed per phone number`,
            'ACCOUNT_LIMIT_REACHED'
          );
        }

        const requestedUsername = req.body?.username ? String(req.body.username).trim() : '';
        if (!requestedUsername) {
          res.json({
            success: true,
            isNewUser: true,
            phoneVerified: true,
            firebaseUid: uid,
            phone: normalizedPhone,
            linkedAccountsCount: existingUsers.length,
            canCreateNew: existingUsers.length < MAX_ACCOUNTS_PER_CONTACT,
          });
          return;
        }

        const validatedUsername = usernameValidator.parse(requestedUsername).toLowerCase();
        // Keep submitted email on mobile signup even when not yet verified via email OTP
        const rawEmail = req.body?.email ? String(req.body.email).trim().toLowerCase() : email?.trim().toLowerCase();
        const validatedEmail = rawEmail ? z.string().email().parse(rawEmail) : null;
        const emailVerificationRequired = false;
        const isFbVerifiedEmail = Boolean(email && fbEmailVerified && validatedEmail === email.trim().toLowerCase());

        const usernameTaken = await AuthModel.findByUsername(validatedUsername);
        if (usernameTaken) {
          throw new HttpError(409, 'Username is already taken', 'CONFLICT');
        }
        if (validatedEmail) {
          const emailCount = await AuthModel.countByEmail(validatedEmail);
          if (emailCount >= MAX_ACCOUNTS_PER_CONTACT) {
            throw new HttpError(
              409,
              `Maximum ${MAX_ACCOUNTS_PER_CONTACT} accounts allowed per email address`,
              'ACCOUNT_LIMIT_REACHED'
            );
          }
        }

        const rawPassword = req.body?.password ? String(req.body.password) : '';
        const passwordHash = rawPassword
          ? await bcrypt.hash(strongPasswordValidator.parse(rawPassword), 12)
          : await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 12);
        const newUser = await AuthModel.createUser({
          username: validatedUsername,
          email: validatedEmail,
          phone: normalizedPhone,
          password_hash: passwordHash,
          name: req.body?.name ? String(req.body.name).trim().slice(0, 120) : validatedUsername,
          phone_verified: true,
          email_verified: isFbVerifiedEmail,
        });

        const issued = await issueSessionAndTokens(newUser, true, meta);

        if (validatedEmail) {
          void sendWelcomeEmail(validatedEmail, String(newUser.name || validatedUsername), validatedUsername).catch((err) =>
            logger.warn('Failed to send welcome email on firebase signup', {
              userId: newUser.id,
              error: err instanceof Error ? err.message : String(err),
            })
          );
        }

        res.status(201).json({
          success: true,
          isNewUser: true,
          phoneVerified: true,
          user: issued.summary,
          sessionId: issued.sessionId,
          accessToken: issued.accessToken,
          refreshToken: issued.refreshToken,
          ...(emailVerificationRequired
            ? {
                emailVerificationRequired: true,
                message: 'Account created with verified phone. Verify your email in Settings to link it.',
              }
            : {}),
        });
        return;
      }

      const activeUsers = existingUsers.filter(
        (u) => u.account_status !== 'banned' && u.account_status !== 'suspended'
      );
      if (activeUsers.length === 0) {
        throw new HttpError(403, `Account is ${existingUsers[0].account_status}`, 'ACCOUNT_RESTRICTED');
      }

      if (activeUsers.length === 1) {
        const user = activeUsers[0];
        if (!user.phone_verified) {
          await ProfileModel.updateProfile(String(user.id), { phone_verified: true });
          user.phone_verified = true;
        }
        await completeUserLogin(user, true, meta, res, { isNewUser: false, phoneVerified: true });
        return;
      }

      // Multiple accounts share this verified E.164 phone -> return selectionToken + accounts[]
      const selectionToken = crypto.randomBytes(24).toString('hex');
      await redis.set(
        `login:select:${selectionToken}`,
        JSON.stringify({
          userIds: activeUsers.map((u) => String(u.id)),
          rememberMe: true,
          meta,
        }),
        'EX',
        300
      );

      res.json({
        success: true,
        isNewUser: false,
        phoneVerified: true,
        accountSelectionRequired: true,
        selectionToken,
        expiresInSeconds: 300,
        canCreateNew: existingUsers.length < MAX_ACCOUNTS_PER_CONTACT,
        accounts: activeUsers.map(toAccountPickerItem),
      });
    } catch (err) {
      next(err);
    }
  },
};
