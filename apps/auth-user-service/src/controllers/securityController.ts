import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction } from 'express';
import {
  assertUuid,
  HttpError,
  revokeAllUserAccessTokens,
  revokeSessionAccess,
} from '@infliq/shared';
import { redis } from '../config';
import { AuthModel, changePasswordSchema } from '../models/auth';
import { ProfileModel } from '../models/profile';
import { updateSecurityPrefsSchema } from '../models/settings';

// Handles "Password & Security" screen (Mobile 4:25014 & Web 150:3998)
export const securityController = {
  async getSecurityOverview(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await ProfileModel.findById(req.user!.sub);
      if (!user) throw new HttpError(404, 'User not found', 'NOT_FOUND');
      const sessions = await AuthModel.listActiveSessions(user.id);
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
      const fields: Record<string, unknown> = {};
      if (patch.twoFactorEnabled !== undefined) fields.two_factor_enabled = patch.twoFactorEnabled;
      if (patch.loginAlertsEnabled !== undefined) fields.login_alerts_enabled = patch.loginAlertsEnabled;

      const updated = await ProfileModel.updateProfile(req.user!.sub, fields);
      if (!updated) throw new HttpError(404, 'User not found', 'NOT_FOUND');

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
      await AuthModel.revokeAllUserSessions(user.id);
      await revokeAllUserAccessTokens(redis, user.id);

      res.json({ success: true, message: 'Password updated successfully. Please sign in again.' });
    } catch (err) {
      next(err);
    }
  },

  async listSessions(req: Request, res: Response, next: NextFunction) {
    try {
      const sessions = await AuthModel.listActiveSessions(req.user!.sub);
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
      await AuthModel.revokeAllUserSessions(req.user!.sub, keepSessionId);
      if (!keepSessionId) {
        await revokeAllUserAccessTokens(redis, req.user!.sub);
      }
      res.json({ success: true, message: 'All other sessions signed out' });
    } catch (err) {
      next(err);
    }
  },
};
