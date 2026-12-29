import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { assertUuid, getUserSummaries, HttpError } from '@infliq/shared';
import { db, redis } from '../config';
import { CommunityModel, createCommunitySchema } from '../models/community';

const updateCommunitySchema = z.object({
  name: z.string().min(2).max(120).optional(),
  description: z.string().max(1000).optional(),
  category: z.string().max(60).optional(),
  isPrivate: z.boolean().optional(),
  isNsfw: z.boolean().optional(),
});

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
      const id = assertUuid(req.params.id, 'communityId');
      const community = await CommunityModel.findById(id);
      if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');
      const viewerId = req.user?.sub;
      let isMember = false;
      if (viewerId) {
        const m = await db('community_members').where({ community_id: id, user_id: viewerId }).first();
        isMember = Boolean(m);
      }
      res.json({ success: true, community: { ...community, isMember } });
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'communityId');
      const community = await CommunityModel.findById(id);
      if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');
      if (String(community.owner_id) !== req.user!.sub) {
        throw new HttpError(403, 'Only community owner can edit this community', 'FORBIDDEN');
      }
      const patch = updateCommunitySchema.parse(req.body);
      const fields: Record<string, unknown> = {};
      if (patch.name !== undefined) fields.name = patch.name;
      if (patch.description !== undefined) fields.description = patch.description;
      if (patch.category !== undefined) fields.category = patch.category;
      if (patch.isPrivate !== undefined) fields.is_private = patch.isPrivate;
      if (patch.isNsfw !== undefined) fields.is_nsfw = patch.isNsfw;
      const [updated] = await db('communities').where({ id }).update({ ...fields, updated_at: db.fn.now() }).returning('*');
      res.json({ success: true, community: updated });
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'communityId');
      const community = await CommunityModel.findById(id);
      if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');
      if (String(community.owner_id) !== req.user!.sub) {
        throw new HttpError(403, 'Only community owner can delete this community', 'FORBIDDEN');
      }
      await db('community_members').where({ community_id: id }).del();
      await db('communities').where({ id }).del();
      res.json({ success: true, deleted: true });
    } catch (err) {
      next(err);
    }
  },

  async join(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'communityId');
      const community = await CommunityModel.findById(id);
      if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');
      if (community.is_private && String(community.owner_id) !== req.user!.sub) {
        throw new HttpError(403, 'This is a private community. Invite or owner approval is required.', 'PRIVATE_COMMUNITY');
      }
      await CommunityModel.join(community.id, req.user!.sub);
      res.json({ success: true, joined: true, communityId: community.id });
    } catch (err) {
      next(err);
    }
  },

  async leave(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'communityId');
      const community = await CommunityModel.findById(id);
      if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');
      if (String(community.owner_id) === req.user!.sub) {
        throw new HttpError(400, 'Community owner cannot leave; transfer ownership or delete the community', 'OWNER_CANNOT_LEAVE');
      }
      await CommunityModel.leave(id, req.user!.sub);
      res.json({ success: true, joined: false, communityId: id });
    } catch (err) {
      next(err);
    }
  },

  async listMembers(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'communityId');
      const community = await CommunityModel.findById(id);
      if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');
      if (community.is_private) {
        const viewerId = req.user?.sub;
        if (!viewerId) throw new HttpError(403, 'Private community members are hidden', 'PRIVATE_COMMUNITY');
        const m = await db('community_members').where({ community_id: id, user_id: viewerId }).first();
        if (!m) throw new HttpError(403, 'Join this private community to view its members', 'PRIVATE_COMMUNITY');
      }

      const limit = Math.min(Number(req.query.limit || 50), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const rows = await CommunityModel.listMembers(id, limit, offset);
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

  async checkMembershipInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'communityId');
      const userId = assertUuid(req.params.userId, 'userId');
      const community = await CommunityModel.findById(id);
      if (!community) {
        res.json({ exists: false, isPrivate: false, isMember: false });
        return;
      }
      const m = await db('community_members').where({ community_id: id, user_id: userId }).first();
      res.json({ exists: true, isPrivate: Boolean(community.is_private), isMember: Boolean(m) });
    } catch (err) {
      next(err);
    }
  },
};
