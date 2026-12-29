import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction } from 'express';
import { HttpError, revokeAllUserAccessTokens } from '@infliq/shared';
import { db, redis } from '../config';
import { AuthModel } from '../models/auth';
import { ProfileModel, toUserSummary } from '../models/profile';
import {
  accountTypeSchema,
  dataExportSchema,
  deleteAccountSchema,
  SettingsModel,
  updateAccessibilitySchema,
  updateLanguageSchema,
  updateNotificationPrefsSchema,
  verificationRequestSchema,
} from '../models/settings';
import { syncUserSummaryCache } from '../services/userCacheService';
import { verifyAndConsumeOtp } from '../services/otpService';

function formatPreferences(row: Record<string, unknown>) {
  return {
    notifications: {
      pauseAll: Boolean(row.pause_all_notifications),
      pushLikesComments: Boolean(row.push_likes_comments),
      pushMessagesCalls: Boolean(row.push_messages_calls),
      pushFollowersRequests: Boolean(row.push_followers_requests),
      pushLiveVideo: Boolean(row.push_live_video),
      pushRecommendations: Boolean(row.push_recommendations),
      emailNotifications: Boolean(row.email_notifications),
    },
    language: {
      appLanguage: String(row.app_language || 'en-US'),
    },
    accessibility: {
      increaseContrast: Boolean(row.increase_contrast),
      reduceMotion: Boolean(row.reduce_motion),
      autoplayVideos: Boolean(row.autoplay_videos),
      showCaptions: Boolean(row.show_captions),
      imageDescriptions: Boolean(row.image_descriptions),
      textSize: String(row.text_size || 'medium'),
    },
    dataSaver: Boolean(row.data_saver),
  };
}

// Handles Notification Preferences, Language, Accessibility, Verified, and Tools screens (Mobile & Web)
export const settingsController = {
  async getAllPreferences(req: Request, res: Response, next: NextFunction) {
    try {
      const prefs = await SettingsModel.getOrCreatePreferences(req.user!.sub);
      res.json({ success: true, preferences: formatPreferences(prefs) });
    } catch (err) {
      next(err);
    }
  },

  async updateNotificationPreferences(req: Request, res: Response, next: NextFunction) {
    try {
      const p = updateNotificationPrefsSchema.parse(req.body);
      const fields: Record<string, unknown> = {};
      if (p.pauseAll !== undefined) fields.pause_all_notifications = p.pauseAll;
      if (p.pushLikesComments !== undefined) fields.push_likes_comments = p.pushLikesComments;
      if (p.pushMessagesCalls !== undefined) fields.push_messages_calls = p.pushMessagesCalls;
      if (p.pushFollowersRequests !== undefined) fields.push_followers_requests = p.pushFollowersRequests;
      if (p.pushLiveVideo !== undefined) fields.push_live_video = p.pushLiveVideo;
      if (p.pushRecommendations !== undefined) fields.push_recommendations = p.pushRecommendations;
      if (p.emailNotifications !== undefined) fields.email_notifications = p.emailNotifications;

      const updated = await SettingsModel.updatePreferences(req.user!.sub, fields);
      res.json({ success: true, notifications: formatPreferences(updated).notifications });
    } catch (err) {
      next(err);
    }
  },

  async updateLanguage(req: Request, res: Response, next: NextFunction) {
    try {
      const { appLanguage } = updateLanguageSchema.parse(req.body);
      const updated = await SettingsModel.updatePreferences(req.user!.sub, { app_language: appLanguage });
      res.json({ success: true, language: formatPreferences(updated).language });
    } catch (err) {
      next(err);
    }
  },

  async updateAccessibility(req: Request, res: Response, next: NextFunction) {
    try {
      const a = updateAccessibilitySchema.parse(req.body);
      const fields: Record<string, unknown> = {};
      if (a.increaseContrast !== undefined) fields.increase_contrast = a.increaseContrast;
      if (a.reduceMotion !== undefined) fields.reduce_motion = a.reduceMotion;
      if (a.autoplayVideos !== undefined) fields.autoplay_videos = a.autoplayVideos;
      if (a.showCaptions !== undefined) fields.show_captions = a.showCaptions;
      if (a.imageDescriptions !== undefined) fields.image_descriptions = a.imageDescriptions;
      if (a.textSize !== undefined) fields.text_size = a.textSize;

      const updated = await SettingsModel.updatePreferences(req.user!.sub, fields);
      res.json({ success: true, accessibility: formatPreferences(updated).accessibility });
    } catch (err) {
      next(err);
    }
  },

  async getVerificationStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await ProfileModel.findById(req.user!.sub);
      if (!user) throw new HttpError(404, 'User not found', 'NOT_FOUND');
      const latest = await SettingsModel.getLatestVerificationRequest(user.id);
      res.json({
        success: true,
        isVerified: Boolean(user.is_verified),
        checklist: {
          profileCompleted: Boolean(user.name && user.bio && user.avatar),
          securityEnabled: Boolean(user.two_factor_enabled && (user.email || user.phone)),
        },
        latestRequest: latest || null,
      });
    } catch (err) {
      next(err);
    }
  },

  async submitVerificationRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const input = verificationRequestSchema.parse(req.body);
      const user = await ProfileModel.findById(req.user!.sub);
      if (!user) throw new HttpError(404, 'User not found', 'NOT_FOUND');
      if (user.is_verified) {
        throw new HttpError(409, 'Account is already verified', 'ALREADY_VERIFIED');
      }
      if (!user.name || !user.bio || !user.avatar) {
        throw new HttpError(400, 'Complete your name, bio, and profile photo before applying for verification', 'PROFILE_INCOMPLETE');
      }
      const existing = await SettingsModel.getLatestVerificationRequest(req.user!.sub);
      if (existing && existing.status === 'pending') {
        throw new HttpError(409, 'A verification request is already pending review', 'CONFLICT');
      }
      const request = await SettingsModel.createVerificationRequest(req.user!.sub, input);
      res.status(201).json({ success: true, request });
    } catch (err) {
      next(err);
    }
  },

  async updateAccountType(req: Request, res: Response, next: NextFunction) {
    try {
      const { accountType } = accountTypeSchema.parse(req.body);
      const updated = await ProfileModel.updateProfile(req.user!.sub, { account_type: accountType });
      if (!updated) throw new HttpError(404, 'User not found', 'NOT_FOUND');
      res.json({ success: true, accountType: updated.account_type });
    } catch (err) {
      next(err);
    }
  },

  async requestDataExport(req: Request, res: Response, next: NextFunction) {
    try {
      const { format } = dataExportSchema.parse(req.body || {});
      const exportJob = await SettingsModel.createDataExport(req.user!.sub, format);
      res.status(202).json({ success: true, export: exportJob });
    } catch (err) {
      next(err);
    }
  },

  async listDataExports(req: Request, res: Response, next: NextFunction) {
    try {
      const exportsList = await SettingsModel.listDataExports(req.user!.sub);
      res.json({ success: true, exports: exportsList });
    } catch (err) {
      next(err);
    }
  },

  async deactivateAccount(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await ProfileModel.findById(req.user!.sub);
      if (!user) throw new HttpError(404, 'User not found', 'NOT_FOUND');

      // Support either password OR OTP (for Firebase phone-only users without a known password)
      if (req.body?.otp) {
        const target = user.phone || user.email;
        if (!target) throw new HttpError(400, 'No recovery contact available for OTP verification', 'BAD_REQUEST');
        await verifyAndConsumeOtp('verify_contact', target, String(req.body.otp));
      } else {
        const { password } = deleteAccountSchema.parse(req.body);
        const valid = await bcrypt.compare(password, user.password_hash);
        if (!valid) throw new HttpError(401, 'Password is incorrect', 'INVALID_CREDENTIALS');
      }

      const updated = await ProfileModel.updateProfile(req.user!.sub, {
        account_status: 'deactivated',
        deactivated_at: new Date(),
      });
      if (!updated) throw new HttpError(404, 'User not found', 'NOT_FOUND');
      await syncUserSummaryCache(toUserSummary(updated));
      await AuthModel.revokeAllUserSessions(updated.id);
      await revokeAllUserAccessTokens(redis, updated.id);
      res.json({ success: true, status: 'deactivated' });
    } catch (err) {
      next(err);
    }
  },

  async requestAccountDeletion(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await ProfileModel.findById(req.user!.sub);
      if (!user) throw new HttpError(404, 'User not found', 'NOT_FOUND');

      let reason = '';
      if (req.body?.otp) {
        const target = user.phone || user.email;
        if (!target) throw new HttpError(400, 'No recovery contact available for OTP verification', 'BAD_REQUEST');
        await verifyAndConsumeOtp('verify_contact', target, String(req.body.otp));
        reason = String(req.body?.reason || '').slice(0, 500);
      } else {
        const parsed = deleteAccountSchema.parse(req.body);
        const valid = await bcrypt.compare(parsed.password, user.password_hash);
        if (!valid) throw new HttpError(401, 'Password is incorrect', 'INVALID_CREDENTIALS');
        reason = parsed.reason || '';
      }

      const deletion = await SettingsModel.scheduleAccountDeletion(user.id, reason);
      const updated = await ProfileModel.updateProfile(user.id, {
        account_status: 'pending_deletion',
        deactivated_at: new Date(),
      });
      await syncUserSummaryCache(toUserSummary(updated));
      await AuthModel.revokeAllUserSessions(user.id);
      await revokeAllUserAccessTokens(redis, user.id);

      res.status(202).json({
        success: true,
        status: 'scheduled',
        scheduledFor: deletion.scheduled_for,
      });
    } catch (err) {
      next(err);
    }
  },

  async cancelAccountDeletion(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.sub;
      await db('account_deletion_requests')
        .where({ user_id: userId, status: 'scheduled' })
        .update({ status: 'cancelled' });
      const updated = await ProfileModel.updateProfile(userId, {
        account_status: 'active',
        deactivated_at: null,
      });
      if (updated) await syncUserSummaryCache(toUserSummary(updated));
      res.json({ success: true, status: 'active', message: 'Scheduled account deletion cancelled' });
    } catch (err) {
      next(err);
    }
  },
};
