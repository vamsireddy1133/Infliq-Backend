import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction } from 'express';
import {
  assertUuid,
  HttpError,
  revokeAllUserAccessTokens,
  revokeSessionAccess,
  signAccessToken,
  signRefreshToken,
  type JwtUserPayload,
} from '@infliq/shared';
import { db, redis } from '../config';
import { AuthModel, changePasswordSchema, hashToken } from '../models/auth';
import { ProfileModel } from '../models/profile';
import { updateSecurityPrefsSchema } from '../models/settings';

export const securityController = {
  async getSecurityOverview(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await ProfileModel.findById(req.user!.sub);
      if (!user) throw new HttpError(404, 'User not found', 'NOT_FOUND');
      const currentSid = req.user!.sid;
      const sessions = (await AuthModel.listActiveSessions(user.id)).map((s: Record<string, unknown>) => ({
        ...s,
        isCurrent: Boolean(currentSid && String(s.id) === currentSid),
      }));
      res.json({
        success: true,
        security: {
          twoFactorEnabled: Boolean(user.two_factor_enabled),
          loginAlertsEnabled: Boolean(user.login_alerts_enabled),
          recoveryEmail: user.email,
          recoveryPhone: user.phone,
          emailVerified: Boolean(user.email_verified),
          phoneVerified: Boolean(user.phone_verified),
          activeSessionsCount: sessions.length,
        },
        sessions,
      });
    } catch (err) {
      next(err);
    }
  },

  async updateSecurityPreferences(req: Request, res: Response, next: NextFunction) {
    try {
      const patch = updateSecurityPrefsSchema.parse(req.body);
      const user = await ProfileModel.findById(req.user!.sub);
      if (!user) throw new HttpError(404, 'User not found', 'NOT_FOUND');

      if (patch.twoFactorEnabled === true) {
        if (!user.email && !user.phone) {
          throw new HttpError(400, 'Add and verify an email or phone number before enabling 2FA', 'MFA_TARGET_MISSING');
        }
        if (req.body?.password) {
          const ok = await bcrypt.compare(String(req.body.password), user.password_hash);
          if (!ok) throw new HttpError(401, 'Current password is incorrect', 'INVALID_CREDENTIALS');
        }
      }

      const fields: Record<string, unknown> = {};
      if (patch.twoFactorEnabled !== undefined) fields.two_factor_enabled = patch.twoFactorEnabled;
      if (patch.loginAlertsEnabled !== undefined) fields.login_alerts_enabled = patch.loginAlertsEnabled;

      const updated = await ProfileModel.updateProfile(req.user!.sub, fields);
      if (!updated) throw new HttpError(404, 'User not found', 'NOT_FOUND');

      if (patch.twoFactorEnabled !== undefined && (user.email || user.phone)) {
        await db('security_emails')
          .insert({
            user_id: user.id,
            event_type: 'two_factor_updated',
            subject: patch.twoFactorEnabled ? 'Two-Factor Authentication enabled' : 'Two-Factor Authentication disabled',
            recipient: user.email || user.phone,
          })
          .catch(() => {});
      }

      res.json({
        success: true,
        security: {
          twoFactorEnabled: Boolean(updated.two_factor_enabled),
          loginAlertsEnabled: Boolean(updated.login_alerts_enabled),
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async changePassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
      const user = await ProfileModel.findById(req.user!.sub);
      if (!user) throw new HttpError(404, 'User not found', 'NOT_FOUND');

      const valid = await bcrypt.compare(currentPassword, user.password_hash);
      if (!valid) throw new HttpError(401, 'Current password is incorrect', 'INVALID_CREDENTIALS');

      const newHash = await bcrypt.hash(newPassword, 12);
      await ProfileModel.updateProfile(user.id, { password_hash: newHash });

      // Log out all other devices immediately while keeping current device logged in with fresh tokens
      const revokedIds = await AuthModel.revokeAllUserSessions(user.id);
      await Promise.all(revokedIds.map((sid) => revokeSessionAccess(redis, sid)));

      const basePayload = { sub: user.id, username: user.username, role: user.role as JwtUserPayload['role'] };
      const refreshToken = signRefreshToken(basePayload, '30d');
      const session = await AuthModel.saveSession({
        userId: user.id,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + 30 * 86400 * 1000),
        deviceName: String(req.headers['x-device-name'] || 'Current Device').slice(0, 120),
        deviceType: String(req.headers['x-device-type'] || 'web').slice(0, 24),
        ipAddress: String(req.ip || ''),
        userAgent: String(req.headers['user-agent'] || '').slice(0, 400),
      });
      const accessToken = signAccessToken({ ...basePayload, sid: String(session.id) });

      if (user.email || user.phone) {
        await db('security_emails')
          .insert({
            user_id: user.id,
            event_type: 'password_changed',
            subject: 'Your INFLIQ password was changed',
            recipient: user.email || user.phone,
          })
          .catch(() => {});
      }

      res.json({
        success: true,
        message: 'Password updated successfully. All other devices have been signed out.',
        sessionId: session.id,
        accessToken,
        refreshToken,
      });
    } catch (err) {
      next(err);
    }
  },

  async listSessions(req: Request, res: Response, next: NextFunction) {
    try {
      const currentSid = req.user!.sid;
      const sessions = (await AuthModel.listActiveSessions(req.user!.sub)).map((s: Record<string, unknown>) => ({
        ...s,
        isCurrent: Boolean(currentSid && String(s.id) === currentSid),
      }));
      res.json({ success: true, sessions });
    } catch (err) {
      next(err);
    }
  },

  async revokeSession(req: Request, res: Response, next: NextFunction) {
    try {
      const sessionId = assertUuid(req.params.sessionId, 'sessionId');
      const count = await AuthModel.revokeSessionById(sessionId, req.user!.sub);
      if (!count) throw new HttpError(404, 'Session not found', 'NOT_FOUND');
      await revokeSessionAccess(redis, sessionId);
      res.json({ success: true, revokedSessionId: sessionId });
    } catch (err) {
      next(err);
    }
  },

  async revokeAllSessions(req: Request, res: Response, next: NextFunction) {
    try {
      const rawKeep = req.query.keepSessionId || req.body?.keepSessionId;
      const keepSessionId = rawKeep ? assertUuid(String(rawKeep), 'keepSessionId') : undefined;
      const revokedIds = await AuthModel.revokeAllUserSessions(req.user!.sub, keepSessionId);
      // Immediately revoke active access tokens for all revoked sessions in Redis
      if (keepSessionId) {
        await Promise.all(revokedIds.map((sid) => revokeSessionAccess(redis, sid)));
      } else {
        await revokeAllUserAccessTokens(redis, req.user!.sub);
      }
      res.json({ success: true, revokedCount: revokedIds.length, message: 'All other sessions signed out' });
    } catch (err) {
      next(err);
    }
  },
};
