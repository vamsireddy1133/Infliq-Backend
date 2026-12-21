import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { getUserSummaries, HttpError } from '@infliq/shared';
import { redis } from '../config';
import { CommunityModel, createCommunitySchema } from '../models/community';

export const communityController = {
  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const input = createCommunitySchema.parse(req.body);
      const baseSlug = input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 100);
      const slug = `${baseSlug || 'community'}-${crypto.randomBytes(3).toString('hex')}`;
      const community = await CommunityModel.create(req.user!.sub, input, slug);
      res.status(201).json({ success: true, community });
    } catch (err) {
      next(err);
    }
  },

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 25), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const category = req.query.category ? String(req.query.category) : undefined;
      const q = req.query.q ? String(req.query.q) : undefined;
      const communities = await CommunityModel.list({ category, q, limit, offset });
      res.json({ success: true, communities });
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const community = await CommunityModel.findById(req.params.id);
      if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');
      res.json({ success: true, community });
    } catch (err) {
      next(err);
    }
  },

  async join(req: Request, res: Response, next: NextFunction) {
    try {
      const community = await CommunityModel.findById(req.params.id);
      if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');
      await CommunityModel.join(community.id, req.user!.sub);
      res.json({ success: true, joined: true, communityId: community.id });
    } catch (err) {
      next(err);
    }
  },

  async leave(req: Request, res: Response, next: NextFunction) {
    try {
      await CommunityModel.leave(req.params.id, req.user!.sub);
      res.json({ success: true, joined: false, communityId: req.params.id });
    } catch (err) {
      next(err);
    }
  },

  async listMembers(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 50), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const rows = await CommunityModel.listMembers(req.params.id, limit, offset);
      const ids = rows.map((r) => String(r.user_id));
      const summaries = await getUserSummaries(redis, ids);
      res.json({
        success: true,
        members: rows.map((r) => ({
          role: r.role,
          joinedAt: r.joined_at,
          user: summaries.get(String(r.user_id)) || null,
        })),
      });
    } catch (err) {
      next(err);
    }
  },

  async myCommunities(req: Request, res: Response, next: NextFunction) {
    try {
      const communities = await CommunityModel.listByUser(req.user!.sub);
      res.json({ success: true, communities });
    } catch (err) {
      next(err);
    }
  },
};
