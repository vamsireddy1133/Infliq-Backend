import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { HttpError } from '@infliq/shared';
import { ProfileModel, toUserSummary, updateProfileSchema } from '../models/profile';
import { syncUserSummaryCache } from '../services/userCacheService';

export const profileController = {
  async getMe(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await ProfileModel.findById(req.user!.sub);
      if (!user) throw new HttpError(404, 'User not found', 'NOT_FOUND');
      res.json({
        success: true,
        user: {
          ...toUserSummary(user),
          email: user.email,
          phone: user.phone,
          location: user.location,
          bio: user.bio,
          isPrivate: user.is_private,
          accountType: user.account_type,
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
      const patch = updateProfileSchema.parse(req.body);
      const fields: Record<string, unknown> = {};

      if (patch.username !== undefined) {
        const lower = patch.username.trim().toLowerCase();
        const taken = await ProfileModel.findByUsername(lower);
        if (taken && taken.id !== req.user!.sub) {
          throw new HttpError(409, 'Username is already taken', 'CONFLICT');
        }
        fields.username = lower;
      }
      if (patch.name !== undefined) fields.name = patch.name;
      if (patch.email !== undefined) fields.email = patch.email ? patch.email.trim().toLowerCase() : null;
      if (patch.phone !== undefined) fields.phone = patch.phone ? patch.phone.trim() : null;
      if (patch.location !== undefined) fields.location = patch.location;
      if (patch.bio !== undefined) fields.bio = patch.bio;
      if (patch.avatar !== undefined) fields.avatar = patch.avatar;
      if (patch.isPrivate !== undefined) fields.is_private = patch.isPrivate;

      const updated = await ProfileModel.updateProfile(req.user!.sub, fields);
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
          isPrivate: updated.is_private,
          accountType: updated.account_type,
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async getPublicProfile(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await ProfileModel.findActiveById(req.params.id);
      if (!user) throw new HttpError(404, 'User not found', 'NOT_FOUND');
      res.json({
        success: true,
        user: {
          ...toUserSummary(user),
          bio: user.bio,
          location: user.location,
          isPrivate: user.is_private,
          accountType: user.account_type,
        },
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
      const users = await ProfileModel.listUsers(limit, offset);
      res.json({ success: true, users });
    } catch (err) {
      next(err);
    }
  },

  async updateStatusInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const { status } = z.object({ status: z.enum(['active', 'suspended', 'banned']) }).parse(req.body);
      const updated = await ProfileModel.updateProfile(req.params.id, { account_status: status });
      if (!updated) throw new HttpError(404, 'User not found', 'NOT_FOUND');
      const summary = toUserSummary(updated);
      await syncUserSummaryCache(summary);
      res.json({ success: true, user: summary });
    } catch (err) {
      next(err);
    }
  },

  async updateVerificationInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const { isVerified } = z.object({ isVerified: z.boolean() }).parse(req.body);
      const updated = await ProfileModel.updateProfile(req.params.id, { is_verified: isVerified });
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
      const { SettingsModel } = await import('../models/settings');
      const status = String(req.query.status || 'pending');
      const requests = await SettingsModel.listVerificationRequests(status);
      res.json({ success: true, requests });
    } catch (err) {
      next(err);
    }
  },

  async reviewVerificationRequestInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const { SettingsModel } = await import('../models/settings');
      const { status, reviewNote } = z
        .object({ status: z.enum(['approved', 'rejected']), reviewNote: z.string().max(500).optional() })
        .parse(req.body);
      const updatedReq = await SettingsModel.reviewVerificationRequest(req.params.id, status, reviewNote || '');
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
