import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { assertUuid, HttpError, revokeAllUserAccessTokens } from '@infliq/shared';
import { db, redis } from '../config';
import { AuthModel, MAX_ACCOUNTS_PER_CONTACT, normalizePhone } from '../models/auth';
import { ProfileModel, toUserSummary, updateProfileSchema } from '../models/profile';
import { SettingsModel } from '../models/settings';
import { verifyAndConsumeOtp } from '../services/otpService';
import { sendSecurityAlertEmail } from '../services/emailService';
import { syncUserSummaryCache } from '../services/userCacheService';

export const profileController = {
  async getMe(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await ProfileModel.findById(req.user!.sub);
      if (!user) throw new HttpError(404, 'User not found', 'NOT_FOUND');
      const scheduledDeletion = await db('account_deletion_requests')
        .where({ user_id: user.id, status: 'scheduled' })
        .orderBy('created_at', 'desc')
        .first()
        .catch(() => null);
      res.json({
        success: true,
        user: {
          ...toUserSummary(user),
          email: user.email,
          phone: user.phone,
          location: user.location,
          bio: user.bio,
          dob: user.dob || null,
          gender: user.gender || null,
          website: user.website || null,
          isPrivate: Boolean(user.is_private),
          accountType: user.account_type,
          accountStatus: user.account_status,
          deletionScheduledAt: scheduledDeletion?.scheduled_for || null,
          emailVerified: Boolean(user.email_verified),
          phoneVerified: Boolean(user.phone_verified),
          createdAt: user.created_at,
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async updateMe(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.sub;
      const current = await ProfileModel.findById(userId);
      if (!current) throw new HttpError(404, 'User not found', 'NOT_FOUND');

      const patch = updateProfileSchema.parse(req.body);
      const fields: Record<string, unknown> = {};

      if (patch.username !== undefined) {
        const lower = patch.username.trim().toLowerCase();
        if (lower !== String(current.username).toLowerCase()) {
          const cooldownKey = `username:cooldown:${userId}`;
          const inCooldown = await redis.get(cooldownKey).catch(() => null);
          if (inCooldown && process.env.NODE_ENV === 'production') {
            throw new HttpError(429, 'Username can only be changed once every 14 days', 'USERNAME_COOLDOWN');
          }
          const taken = await ProfileModel.findByUsername(lower);
          if (taken && taken.id !== userId) {
            throw new HttpError(409, 'Username is already taken', 'CONFLICT');
          }
          fields.username = lower;
          await redis.set(cooldownKey, '1', 'EX', 14 * 86400).catch(() => {});
        }
      }

      const nextEmail = patch.email !== undefined ? (patch.email ? patch.email.trim().toLowerCase() : null) : current.email;
      const nextPhone = patch.phone !== undefined ? (patch.phone ? normalizePhone(patch.phone) : null) : current.phone;
      if (!nextEmail && !nextPhone) {
        throw new HttpError(400, 'At least one recovery email or phone number is required', 'CONTACT_REQUIRED');
      }

      if (patch.email !== undefined && nextEmail !== current.email) {
        if (nextEmail) {
          const emailCount = await AuthModel.countByEmail(nextEmail, userId);
          if (emailCount >= MAX_ACCOUNTS_PER_CONTACT) {
            throw new HttpError(
              409,
              `Maximum ${MAX_ACCOUNTS_PER_CONTACT} accounts allowed per email address`,
              'ACCOUNT_LIMIT_REACHED'
            );
          }
          if (!patch.otp && !patch.verificationToken) {
            throw new HttpError(
              400,
              'OTP verification is required to change your email address (call POST /api/auth/otp/send with purpose: "verify_contact")',
              'OTP_REQUIRED'
            );
          }
          await verifyAndConsumeOtp('verify_contact', nextEmail, patch.otp, patch.verificationToken);
        }
        fields.email = nextEmail;
        fields.email_verified = Boolean(nextEmail);
        await db('security_emails')
          .insert({
            user_id: userId,
            event_type: 'email_changed',
            subject: 'Your INFLIQ account email was updated',
            recipient: nextEmail || current.email || '',
          })
          .catch(() => {});
        if (current.email && String(current.email).includes('@')) {
          void sendSecurityAlertEmail(
            String(current.email),
            'Your INFLIQ account email was updated',
            `The email address for your INFLIQ account @${current.username} was changed.`
          ).catch(() => {});
        }
      }

      if (patch.phone !== undefined && nextPhone !== current.phone) {
        if (nextPhone) {
          const phoneCount = await AuthModel.countByPhone(nextPhone, userId);
          if (phoneCount >= MAX_ACCOUNTS_PER_CONTACT) {
            throw new HttpError(
              409,
              `Maximum ${MAX_ACCOUNTS_PER_CONTACT} accounts allowed per phone number`,
              'ACCOUNT_LIMIT_REACHED'
            );
          }
          if (!patch.otp && !patch.verificationToken) {
            throw new HttpError(
              400,
              'OTP verification is required to change your phone number (call POST /api/auth/otp/send with purpose: "verify_contact")',
              'OTP_REQUIRED'
            );
          }
          await verifyAndConsumeOtp('verify_contact', nextPhone, patch.otp, patch.verificationToken);
        }
        fields.phone = nextPhone;
        fields.phone_verified = Boolean(nextPhone);
      }

      if (patch.name !== undefined) fields.name = patch.name;
      if (patch.location !== undefined) fields.location = patch.location;
      if (patch.bio !== undefined) fields.bio = patch.bio;
      if (patch.dob !== undefined) fields.dob = patch.dob;
      if (patch.gender !== undefined) fields.gender = patch.gender;
      if (patch.website !== undefined) fields.website = patch.website;
      if (patch.avatar !== undefined) fields.avatar = patch.avatar;
      if (patch.isPrivate !== undefined) fields.is_private = patch.isPrivate;

      const updated = Object.keys(fields).length > 0 ? await ProfileModel.updateProfile(userId, fields) : current;
      if (!updated) throw new HttpError(404, 'User not found', 'NOT_FOUND');

      const summary = toUserSummary(updated);
      await syncUserSummaryCache(summary);

      res.json({
        success: true,
        user: {
          ...summary,
          email: updated.email,
          phone: updated.phone,
          location: updated.location,
          bio: updated.bio,
          dob: updated.dob || null,
          gender: updated.gender || null,
          website: updated.website || null,
          isPrivate: Boolean(updated.is_private),
          accountType: updated.account_type,
          emailVerified: Boolean(updated.email_verified),
          phoneVerified: Boolean(updated.phone_verified),
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async getPublicProfile(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = assertUuid(req.params.id, 'userId');
      const user = await ProfileModel.findActiveById(userId);
      if (!user) throw new HttpError(404, 'User not found', 'NOT_FOUND');
      res.json({
        success: true,
        user: {
          ...toUserSummary(user),
          bio: user.bio,
          location: user.location,
          website: user.website || null,
          gender: user.gender || null,
          isPrivate: Boolean(user.is_private),
          accountType: user.account_type,
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async getByUsername(req: Request, res: Response, next: NextFunction) {
    try {
      const username = String(req.params.username || '').trim().toLowerCase();
      if (!username) throw new HttpError(400, 'Username is required', 'BAD_REQUEST');
      const user = await ProfileModel.findByUsername(username);
      if (!user || user.account_status !== 'active') throw new HttpError(404, 'User not found', 'NOT_FOUND');
      res.json({
        success: true,
        user: {
          ...toUserSummary(user),
          bio: user.bio,
          location: user.location,
          website: user.website || null,
          gender: user.gender || null,
          isPrivate: Boolean(user.is_private),
          accountType: user.account_type,
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async listPublicUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 25), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const q = req.query.q ? String(req.query.q) : undefined;
      const excludeSelf = req.query.excludeSelf !== 'false';
      const excludeUserId = excludeSelf ? req.user?.sub : undefined;

      const { total, rows } = await ProfileModel.listPublicUsers({ q, excludeUserId, limit, offset });
      const users = (rows as Array<Record<string, unknown>>).map((u) => ({
        ...toUserSummary(u),
        bio: u.bio || '',
        location: u.location || '',
        accountType: u.account_type || 'personal',
        createdAt: u.created_at,
      }));
      res.json({ success: true, total, count: users.length, users });
    } catch (err) {
      next(err);
    }
  },

  async searchPublicUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const q = String(req.query.q || '').trim().replace(/^@+/, '').trim();
      const limit = Math.min(Number(req.query.limit || 20), 50);
      if (!q) {
        res.json({ success: true, users: [] });
        return;
      }
      const viewerId = req.user?.sub;
      const includeSelf = req.query.includeSelf === 'true';
      const rows = await ProfileModel.searchUsers(q, limit, includeSelf ? undefined : viewerId);
      res.json({
        success: true,
        users: rows.map((r: Record<string, unknown>) => ({
          ...toUserSummary(r),
          isSelf: Boolean(viewerId && String(r.id) === viewerId),
        })),
      });
    } catch (err) {
      next(err);
    }
  },

  async batchSummaries(req: Request, res: Response, next: NextFunction) {
    try {
      const { userIds } = z.object({ userIds: z.array(z.string().uuid()).max(200) }).parse(req.body);
      if (userIds.length === 0) {
        res.json({ users: [] });
        return;
      }
      const rows = await ProfileModel.findManyByIds(userIds);
      res.json({ users: rows.map(toUserSummary) });
    } catch (err) {
      next(err);
    }
  },

  async listUsersInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 50), 200);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const [users, countRow] = await Promise.all([
        ProfileModel.listUsers(limit, offset),
        db('users').count('* as cnt').first(),
      ]);
      const total = Number((countRow as { cnt?: string | number } | undefined)?.cnt || users.length);
      res.json({ success: true, total, limit, offset, users });
    } catch (err) {
      next(err);
    }
  },

  async getPreferencesInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = assertUuid(req.params.id, 'userId');
      const row = await SettingsModel.getOrCreatePreferences(userId);
      res.json({
        success: true,
        notifications: {
          pauseAll: Boolean(row.pause_all_notifications),
          pushLikesComments: Boolean(row.push_likes_comments),
          pushMessagesCalls: Boolean(row.push_messages_calls),
          pushFollowersRequests: Boolean(row.push_followers_requests),
          pushLiveVideo: Boolean(row.push_live_video),
          pushRecommendations: Boolean(row.push_recommendations),
          emailNotifications: Boolean(row.email_notifications),
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async updatePrivacyInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = assertUuid(req.params.id, 'userId');
      const { isPrivate } = z.object({ isPrivate: z.boolean() }).parse(req.body);
      const updated = await ProfileModel.updateProfile(userId, { is_private: isPrivate });
      if (!updated) throw new HttpError(404, 'User not found', 'NOT_FOUND');
      await syncUserSummaryCache(toUserSummary(updated));
      res.json({ success: true, isPrivate: Boolean(updated.is_private) });
    } catch (err) {
      next(err);
    }
  },

  async updateStatusInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = assertUuid(req.params.id, 'userId');
      const { status } = z.object({ status: z.enum(['active', 'suspended', 'banned']) }).parse(req.body);
      const updated = await ProfileModel.updateProfile(userId, { account_status: status });
      if (!updated) throw new HttpError(404, 'User not found', 'NOT_FOUND');
      const summary = toUserSummary(updated);
      await syncUserSummaryCache(summary);
      if (status === 'banned' || status === 'suspended') {
        await AuthModel.revokeAllUserSessions(userId);
        await revokeAllUserAccessTokens(redis, userId);
      }
      res.json({ success: true, user: summary });
    } catch (err) {
      next(err);
    }
  },

  async updateVerificationInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = assertUuid(req.params.id, 'userId');
      const { isVerified } = z.object({ isVerified: z.boolean() }).parse(req.body);
      const updated = await ProfileModel.updateProfile(userId, { is_verified: isVerified });
      if (!updated) throw new HttpError(404, 'User not found', 'NOT_FOUND');
      const summary = toUserSummary(updated);
      await syncUserSummaryCache(summary);
      res.json({ success: true, user: summary });
    } catch (err) {
      next(err);
    }
  },

  async listVerificationRequestsInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const status = String(req.query.status || 'pending');
      const requests = await SettingsModel.listVerificationRequests(status);
      res.json({ success: true, requests });
    } catch (err) {
      next(err);
    }
  },

  async reviewVerificationRequestInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const reqId = assertUuid(req.params.id, 'requestId');
      const { status, reviewNote } = z
        .object({ status: z.enum(['approved', 'rejected']), reviewNote: z.string().max(500).optional() })
        .parse(req.body);
      const updatedReq = await SettingsModel.reviewVerificationRequest(reqId, status, reviewNote || '');
      if (!updatedReq) throw new HttpError(404, 'Verification request not found', 'NOT_FOUND');

      if (status === 'approved') {
        const user = await ProfileModel.updateProfile(updatedReq.user_id, { is_verified: true });
        if (user) await syncUserSummaryCache(toUserSummary(user));
      }
      res.json({ success: true, request: updatedReq });
    } catch (err) {
      next(err);
    }
  },
};
