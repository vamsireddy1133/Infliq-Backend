import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { HttpError, signAccessToken, signRefreshToken, type JwtUserPayload } from '@infliq/shared';
import { JWT_REFRESH_SECRET } from '../config';
import {
  AuthModel,
  checkUsernameSchema,
  forgotPasswordSchema,
  hashToken,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  sendOtpSchema,
  verifyOtpSchema,
} from '../models/auth';
import { ProfileModel, toUserSummary } from '../models/profile';
import { issueOtp, verifyAndConsumeOtp } from '../services/otpService';
import { verifyFirebasePhoneToken } from '../services/firebaseAuthService';
import { syncUserSummaryCache } from '../services/userCacheService';

function getClientMeta(req: Request, body?: { deviceName?: string; deviceType?: string }) {
  return {
    deviceName: body?.deviceName || String(req.headers['x-device-name'] || 'Browser / App').slice(0, 120),
    deviceType: body?.deviceType || String(req.headers['x-device-type'] || 'web').slice(0, 24),
    ipAddress: String(req.ip || req.socket.remoteAddress || '').slice(0, 64),
    userAgent: String(req.headers['user-agent'] || '').slice(0, 400),
  };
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
      const base = username.slice(0, 32);
      const rand2 = Math.floor(10 + Math.random() * 89);
      const rand3 = Math.floor(100 + Math.random() * 899);
      const candidates = [
        username,
        `${base}_${rand2}`,
        `${base}.${rand2}`,
        `${base}${rand3}`,
        `${base}_official`,
        `the_${base}`.slice(0, 40),
      ];

      const taken = await AuthModel.findExistingUsernames(candidates);
      const available = !taken.has(username);
      const suggestions = available ? [] : candidates.slice(1).filter((c) => !taken.has(c)).slice(0, 3);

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
      await verifyAndConsumeOtp(purpose, target, code);
      res.json({ success: true, verified: true });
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

      let phoneVerified = false;
      let emailVerified = false;
      if (data.otp) {
        const otpTarget = normalizedPhone || normalizedEmail!;
        await verifyAndConsumeOtp('register', otpTarget, data.otp);
        if (normalizedPhone) phoneVerified = true;
        else emailVerified = true;
      }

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

      const summary = toUserSummary(user);
      await syncUserSummaryCache(summary);

      const tokenPayload = { sub: summary.id, username: summary.username, role: user.role as JwtUserPayload['role'] };
      const accessToken = signAccessToken(tokenPayload);
      const refreshToken = signRefreshToken(tokenPayload);
      const meta = getClientMeta(req, data);

      const session = await AuthModel.saveSession({
        userId: summary.id,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + 30 * 86400 * 1000),
        ...meta,
      });

      res.status(201).json({
        success: true,
        user: summary,
        sessionId: session.id,
        accessToken,
        refreshToken,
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

      // Reactivate temporarily deactivated account on explicit login
      if (user.account_status === 'deactivated') {
        await ProfileModel.updateProfile(user.id, { account_status: 'active', deactivated_at: null });
        user.account_status = 'active';
      }

      const summary = toUserSummary(user);
      await syncUserSummaryCache(summary);

      const tokenPayload = { sub: summary.id, username: summary.username, role: user.role as JwtUserPayload['role'] };
      const accessToken = signAccessToken(tokenPayload);
      const refreshToken = signRefreshToken(tokenPayload);
      const ttlDays = data.rememberMe ? 30 : 7;
      const meta = getClientMeta(req, data);

      const session = await AuthModel.saveSession({
        userId: summary.id,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + ttlDays * 86400 * 1000),
        ...meta,
      });

      res.json({
        success: true,
        user: summary,
        sessionId: session.id,
        twoFactorRequired: Boolean(user.two_factor_enabled),
        accessToken,
        refreshToken,
      });
    } catch (err) {
      next(err);
    }
  },

  async forgotPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { identifier } = forgotPasswordSchema.parse(req.body);
      const user = await AuthModel.findByIdentifier(identifier);
      // Avoid user enumeration in production; still issue OTP when user exists
      if (!user) {
        res.json({ success: true, message: 'If an account matches, a reset code has been sent' });
        return;
      }
      const target = user.email || user.phone || identifier;
      const result = await issueOtp('reset_password', target);
      res.json({
        success: true,
        message: 'Password reset code sent',
        targetHint: target.includes('@') ? 'email' : 'phone',
        ...result,
      });
    } catch (err) {
      next(err);
    }
  },

  async resetPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { identifier, code, newPassword } = resetPasswordSchema.parse(req.body);
      const user = await AuthModel.findByIdentifier(identifier);
      if (!user) throw new HttpError(400, 'Invalid reset request', 'BAD_REQUEST');

      const target = user.email || user.phone || identifier;
      await verifyAndConsumeOtp('reset_password', target, code);

      const passwordHash = await bcrypt.hash(newPassword, 12);
      await ProfileModel.updateProfile(user.id, { password_hash: passwordHash });
      await AuthModel.revokeAllUserSessions(user.id);

      res.json({ success: true, message: 'Password reset successfully' });
    } catch (err) {
      next(err);
    }
  },

  async refresh(req: Request, res: Response, next: NextFunction) {
    try {
      const refreshToken = String(req.body?.refreshToken || '');
      if (!refreshToken) throw new HttpError(400, 'Missing refreshToken', 'BAD_REQUEST');

      const decoded = jwt.verify(refreshToken, JWT_REFRESH_SECRET, { algorithms: ['HS256'] }) as JwtUserPayload;
      const record = await AuthModel.findValidRefreshToken(hashToken(refreshToken));
      if (!record) throw new HttpError(401, 'Refresh token revoked or expired', 'UNAUTHORIZED');

      await AuthModel.revokeSessionById(record.id);

      const user = await ProfileModel.findById(decoded.sub);
      if (!user || user.account_status !== 'active') {
        throw new HttpError(403, 'Account unavailable', 'ACCOUNT_RESTRICTED');
      }

      const tokenPayload = { sub: user.id, username: user.username, role: user.role as JwtUserPayload['role'] };
      const newAccessToken = signAccessToken(tokenPayload);
      const newRefreshToken = signRefreshToken(tokenPayload);

      const session = await AuthModel.saveSession({
        userId: user.id,
        tokenHash: hashToken(newRefreshToken),
        expiresAt: new Date(Date.now() + 30 * 86400 * 1000),
        deviceName: record.device_name,
        deviceType: record.device_type,
        ipAddress: String(req.ip || record.ip_address || ''),
        userAgent: String(req.headers['user-agent'] || record.user_agent || ''),
      });

      res.json({ success: true, sessionId: session.id, accessToken: newAccessToken, refreshToken: newRefreshToken });
    } catch (err) {
      next(err);
    }
  },

  async logout(req: Request, res: Response, next: NextFunction) {
    try {
      const refreshToken = String(req.body?.refreshToken || '');
      if (refreshToken) {
        await AuthModel.revokeRefreshTokenByHash(hashToken(refreshToken));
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

      // Match either full E.164 (+918309470360) or local 10-digit phone (8309470360)
      let user =
        (await AuthModel.findByIdentifier(phoneNumber)) ||
        (localDigits ? await AuthModel.findByIdentifier(localDigits) : null);

      let isNewUser = false;

      if (user) {
        if (user.account_status === 'banned' || user.account_status === 'suspended') {
          throw new HttpError(403, `Account is ${user.account_status}`, 'ACCOUNT_RESTRICTED');
        }
        if (!user.phone_verified) {
          await ProfileModel.updateProfile(user.id, { phone_verified: true });
          user.phone_verified = true;
        }
      } else {
        const requestedUsername = req.body?.username ? String(req.body.username).trim().toLowerCase() : '';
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
        const conflict = await AuthModel.findConflict({ username: requestedUsername });
        if (conflict) throw new HttpError(409, 'Username is already taken', 'CONFLICT');

        const randomPassHash = await bcrypt.hash(`fb_${uid}_${Date.now()}`, 10);
        user = await AuthModel.createUser({
          username: requestedUsername,
          email: req.body?.email ? String(req.body.email).trim().toLowerCase() : email || null,
          phone: phoneNumber,
          password_hash: randomPassHash,
          name: req.body?.name ? String(req.body.name).trim() : requestedUsername,
          phone_verified: true,
          email_verified: Boolean(email),
        });
        isNewUser = true;
      }

      const summary = toUserSummary(user);
      await syncUserSummaryCache(summary);

      const tokenPayload = { sub: summary.id, username: summary.username, role: user.role as JwtUserPayload['role'] };
      const accessToken = signAccessToken(tokenPayload);
      const refreshToken = signRefreshToken(tokenPayload);
      const meta = getClientMeta(req, req.body);

      const session = await AuthModel.saveSession({
        userId: summary.id,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + 30 * 86400 * 1000),
        ...meta,
      });

      res.json({
        success: true,
        isNewUser,
        firebaseUid: uid,
        user: summary,
        sessionId: session.id,
        accessToken,
        refreshToken,
      });
    } catch (err) {
      next(err);
    }
  },
};
