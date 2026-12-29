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
import { db, redis } from '../config';
import {
  AuthModel,
  checkUsernameSchema,
  forgotPasswordSchema,
  hashToken,
  loginSchema,
  normalizePhone,
  registerSchema,
  resetPasswordSchema,
  sendOtpSchema,
  usernameValidator,
  verify2faLoginSchema,
  verifyOtpSchema,
} from '../models/auth';
import { ProfileModel, toUserSummary } from '../models/profile';
import { issueOtp, verifyAndConsumeOtp, verifyOtpStep } from '../services/otpService';
import { verifyFirebasePhoneToken } from '../services/firebaseAuthService';
import { syncUserSummaryCache } from '../services/userCacheService';
import { z } from 'zod';

function getClientMeta(req: Request, body?: { deviceName?: string; deviceType?: string }) {
  return {
    deviceName: body?.deviceName || String(req.headers['x-device-name'] || 'Browser / App').slice(0, 120),
    deviceType: body?.deviceType || String(req.headers['x-device-type'] || 'web').slice(0, 24),
    ipAddress: String(req.ip || req.socket.remoteAddress || '').slice(0, 64),
    userAgent: String(req.headers['user-agent'] || '').slice(0, 400),
  };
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

async function recordSecurityEmailEvent(userId: string, eventType: string, subject: string, recipient: string | null) {
  if (!recipient) return;
  await db('security_emails')
    .insert({ user_id: userId, event_type: eventType, subject, recipient })
    .catch(() => {});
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
      res.json({ success: true, message: 'Verification code sent', ...result });
    } catch (err) {
      next(err);
    }
  },

  async verifyOtp(req: Request, res: Response, next: NextFunction) {
    try {
      const { target, purpose, code } = verifyOtpSchema.parse(req.body);
      const { verificationToken } = await verifyOtpStep(purpose, target, code);
      res.json({ success: true, verified: true, verificationToken });
    } catch (err) {
      next(err);
    }
  },

  async register(req: Request, res: Response, next: NextFunction) {
    try {
      const data = registerSchema.parse(req.body);
      const normalizedEmail = data.email ? data.email.trim().toLowerCase() : undefined;
      const rawPhone = data.phone ? data.phone.trim() : undefined;
      const normalizedPhone = rawPhone ? normalizePhone(rawPhone) : undefined;
      const normalizedUsername = data.username.trim().toLowerCase();

      const existing = await AuthModel.findConflict({
        username: normalizedUsername,
        email: normalizedEmail,
        phone: normalizedPhone,
      });
      if (existing) {
        throw new HttpError(409, 'Username, email, or mobile number is already registered', 'CONFLICT');
      }

      // Accept OTP verified against either raw phone input or normalized E.164 phone
      const otpTarget = rawPhone || normalizedEmail!;
      try {
        await verifyAndConsumeOtp('register', otpTarget, data.otp, data.verificationToken);
      } catch (err) {
        if (normalizedPhone && normalizedPhone !== otpTarget) {
          await verifyAndConsumeOtp('register', normalizedPhone, data.otp, data.verificationToken);
        } else {
          throw err;
        }
      }
      const phoneVerified = Boolean(normalizedPhone);
      const emailVerified = !normalizedPhone && Boolean(normalizedEmail);

      const passwordHash = await bcrypt.hash(data.password, 12);
      const user = await AuthModel.createUser({
        username: normalizedUsername,
        email: normalizedEmail || null,
        phone: normalizedPhone || null,
        password_hash: passwordHash,
        name: data.name || normalizedUsername,
        phone_verified: phoneVerified,
        email_verified: emailVerified,
      });

      const meta = getClientMeta(req, data);
      const issued = await issueSessionAndTokens(user, true, meta);

      res.status(201).json({
        success: true,
        user: issued.summary,
        sessionId: issued.sessionId,
        accessToken: issued.accessToken,
        refreshToken: issued.refreshToken,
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

      const user = await AuthModel.findByIdentifier(data.identifier);
      // Constant-time bcrypt compare even when user is not found (prevents timing oracle)
      const hashToCheck = user?.password_hash || DUMMY_BCRYPT_HASH;
      const passwordMatches = await bcrypt.compare(data.password, hashToCheck);
      if (!user || !passwordMatches) {
        const nextFails = await redis.incr(failKey).catch(() => 1);
        if (nextFails === 1) await redis.expire(failKey, 900).catch(() => {});
        throw new HttpError(401, 'Invalid credentials', 'INVALID_CREDENTIALS');
      }
      await redis.del(failKey).catch(() => {});

      if (user.account_status === 'banned' || user.account_status === 'suspended') {
        throw new HttpError(403, `Account is ${user.account_status}`, 'ACCOUNT_RESTRICTED');
      }

      const wasPendingDeletion = user.account_status === 'pending_deletion';
      await restoreIfPendingOrDeactivated(user);
      const meta = getClientMeta(req, data);

      // Enforce 2FA challenge instead of issuing active tokens when two_factor_enabled is true
      if (user.two_factor_enabled) {
        const target = user.email || user.phone;
        if (!target) {
          throw new HttpError(400, 'No verified recovery email or phone available for 2FA', 'MFA_TARGET_MISSING');
        }
        await issueOtp('login', target);
        const challengeToken = crypto.randomBytes(24).toString('hex');
        await redis.set(
          `mfa:challenge:${challengeToken}`,
          JSON.stringify({ userId: String(user.id), target, rememberMe: data.rememberMe, meta }),
          'EX',
          300
        );
        res.json({
          success: true,
          twoFactorRequired: true,
          challengeToken,
          targetHint: target.includes('@') ? 'email' : 'phone',
          message: 'Two-factor verification code sent (or enter a 2FA recovery code)',
        });
        return;
      }

      const issued = await issueSessionAndTokens(user, data.rememberMe, meta);
      if (user.login_alerts_enabled) {
        void recordSecurityEmailEvent(
          String(user.id),
          'login_alert',
          `New sign-in from ${meta.deviceName}`,
          user.email || user.phone || null
        );
      }
      res.json({
        success: true,
        user: issued.summary,
        sessionId: issued.sessionId,
        twoFactorRequired: false,
        ...(wasPendingDeletion ? { restoredFromPendingDeletion: true } : {}),
        accessToken: issued.accessToken,
        refreshToken: issued.refreshToken,
      });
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
      const user = await AuthModel.findByIdentifier(identifier);
      // Uniform response to prevent account enumeration
      if (user) {
        const target = user.email || user.phone || identifier;
        await issueOtp('reset_password', target).catch(() => {});
      }
      res.json({
        success: true,
        message: 'If an account matches, a verification code has been sent.',
      });
    } catch (err) {
      next(err);
    }
  },

  async resetPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { identifier, code, verificationToken, newPassword } = resetPasswordSchema.parse(req.body);
      const user = await AuthModel.findByIdentifier(identifier);
      if (!user) throw new HttpError(400, 'Invalid reset request', 'BAD_REQUEST');

      const target = user.email || user.phone || identifier;
      await verifyAndConsumeOtp('reset_password', target, code, verificationToken);

      const passwordHash = await bcrypt.hash(newPassword, 12);
      await ProfileModel.updateProfile(user.id, { password_hash: passwordHash });
      await AuthModel.revokeAllUserSessions(user.id);
      await revokeAllUserAccessTokens(redis, user.id);
      void recordSecurityEmailEvent(String(user.id), 'password_reset', 'Your INFLIQ password was reset', user.email || user.phone || null);

      res.json({ success: true, message: 'Password reset successfully' });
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

      // 8-second grace window handles concurrent 401 refresh storms cleanly without nuclear logout
      const graceCached = await redis.get(graceKey).catch(() => null);
      if (graceCached) {
        const cached = JSON.parse(graceCached) as { sessionId: string; accessToken: string; refreshToken: string };
        res.json({ success: true, ...cached });
        return;
      }

      const record = await AuthModel.consumeRefreshTokenAtomic(tokenHash);
      if (!record) {
        const existing = await AuthModel.findRefreshTokenAnyState(tokenHash);
        if (existing && existing.revoked) {
          await AuthModel.revokeAllUserSessions(String(existing.user_id));
          await revokeAllUserAccessTokens(redis, String(existing.user_id));
          throw new HttpError(401, 'Refresh token reuse detected. All sessions revoked.', 'TOKEN_REUSE_DETECTED');
        }
        throw new HttpError(401, 'Refresh token revoked or expired', 'UNAUTHORIZED');
      }

      const user = await ProfileModel.findById(decoded.sub);
      if (!user || user.account_status !== 'active') {
        throw new HttpError(403, 'Account unavailable', 'ACCOUNT_RESTRICTED');
      }

      const originalDurationMs = new Date(record.expires_at).getTime() - new Date(record.created_at).getTime();
      const rememberMe = originalDurationMs > 8 * 86400 * 1000;
      const issued = await issueSessionAndTokens(user, rememberMe, {
        deviceName: record.device_name,
        deviceType: record.device_type,
        ipAddress: String(req.ip || record.ip_address || ''),
        userAgent: String(req.headers['user-agent'] || record.user_agent || ''),
      });

      const responsePayload = {
        sessionId: issued.sessionId,
        accessToken: issued.accessToken,
        refreshToken: issued.refreshToken,
      };
      await redis.set(graceKey, JSON.stringify(responsePayload), 'EX', 8).catch(() => {});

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

      const { uid, phoneNumber, email } = await verifyFirebasePhoneToken(idToken);
      const localDigits = phoneNumber.replace(/^\+91/, '').replace(/\D/g, '');

      let user =
        (await AuthModel.findByIdentifier(phoneNumber)) ||
        (localDigits ? await AuthModel.findByIdentifier(localDigits) : null);

      let isNewUser = false;

      if (user) {
        if (user.account_status === 'banned' || user.account_status === 'suspended') {
          throw new HttpError(403, `Account is ${user.account_status}`, 'ACCOUNT_RESTRICTED');
        }
        await restoreIfPendingOrDeactivated(user);
        if (!user.phone_verified) {
          await ProfileModel.updateProfile(user.id, { phone_verified: true });
          user.phone_verified = true;
        }
      } else {
        const requestedUsername = req.body?.username ? String(req.body.username).trim() : '';
        if (!requestedUsername) {
          res.json({
            success: true,
            isNewUser: true,
            phoneVerified: true,
            firebaseUid: uid,
            phone: phoneNumber,
          });
          return;
        }

        const validatedUsername = usernameValidator.parse(requestedUsername).toLowerCase();
        const rawEmail = req.body?.email ? String(req.body.email).trim().toLowerCase() : email?.toLowerCase();
        const validatedEmail = rawEmail ? z.string().email().parse(rawEmail) : null;

        const existing = await AuthModel.findConflict({
          username: validatedUsername,
          email: validatedEmail || undefined,
          phone: phoneNumber,
        });
        if (existing) {
          throw new HttpError(409, 'Username, email, or mobile number is already registered', 'CONFLICT');
        }

        const randomPass = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 12);
        user = await AuthModel.createUser({
          username: validatedUsername,
          email: validatedEmail,
          phone: phoneNumber,
          password_hash: randomPass,
          name: req.body?.name ? String(req.body.name).trim().slice(0, 120) : validatedUsername,
          phone_verified: true,
          email_verified: false,
        });
        isNewUser = true;
      }

      const meta = getClientMeta(req, req.body);
      const issued = await issueSessionAndTokens(user, true, meta);

      res.json({
        success: true,
        isNewUser,
        phoneVerified: true,
        user: issued.summary,
        sessionId: issued.sessionId,
        accessToken: issued.accessToken,
        refreshToken: issued.refreshToken,
      });
    } catch (err) {
      next(err);
    }
  },
};
