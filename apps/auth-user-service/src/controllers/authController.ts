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
      const normalizedPhone = data.phone ? data.phone.trim() : undefined;
      const normalizedUsername = data.username.trim().toLowerCase();

      const existing = await AuthModel.findConflict({
        username: normalizedUsername,
        email: normalizedEmail,
        phone: normalizedPhone,
      });
      if (existing) {
        throw new HttpError(409, 'Username, email, or mobile number is already registered', 'CONFLICT');
      }

      // Enforce OTP verification before creating an active account
      const otpTarget = normalizedPhone || normalizedEmail!;
      await verifyAndConsumeOtp('register', otpTarget, data.otp, data.verificationToken);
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
      const user = await AuthModel.findByIdentifier(data.identifier);
      if (!user || !(await bcrypt.compare(data.password, user.password_hash))) {
        throw new HttpError(401, 'Invalid credentials', 'INVALID_CREDENTIALS');
      }
      if (user.account_status === 'banned' || user.account_status === 'suspended') {
        throw new HttpError(403, `Account is ${user.account_status}`, 'ACCOUNT_RESTRICTED');
      }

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
          message: 'Two-factor verification code sent',
        });
        return;
      }

      const issued = await issueSessionAndTokens(user, data.rememberMe, meta);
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
      await verifyAndConsumeOtp('login', challenge.target, code);
      await redis.del(key);

      const user = await ProfileModel.findById(challenge.userId);
      if (!user || user.account_status === 'banned' || user.account_status === 'suspended') {
        throw new HttpError(403, 'Account unavailable', 'ACCOUNT_RESTRICTED');
      }

      const issued = await issueSessionAndTokens(user, challenge.rememberMe, challenge.meta);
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
      const record = await AuthModel.consumeRefreshTokenAtomic(tokenHash);
      if (!record) {
        // Check for refresh token reuse (already revoked token replayed)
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

      // Preserve original rememberMe TTL (7d vs 30d)
      const originalDurationMs = new Date(record.expires_at).getTime() - new Date(record.created_at).getTime();
      const rememberMe = originalDurationMs > 8 * 86400 * 1000;
      const issued = await issueSessionAndTokens(user, rememberMe, {
        deviceName: record.device_name,
        deviceType: record.device_type,
        ipAddress: String(req.ip || record.ip_address || ''),
        userAgent: String(req.headers['user-agent'] || record.user_agent || ''),
      });

      res.json({
        success: true,
        sessionId: issued.sessionId,
        accessToken: issued.accessToken,
        refreshToken: issued.refreshToken,
      });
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
          if (decoded.sid) await revokeSessionAccess(redis, decoded.sid);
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
