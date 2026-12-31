import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { assertUuid, getUserSummaries, HttpError } from '@infliq/shared';
import { db, redis } from '../config';
import {
  CommunityModel,
  createCommunitySchema,
  hydrateCommunityCards,
  parseListCommunitiesQuery,
  updateCommunitySchema,
} from '../models/community';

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
      const [hydrated] = await hydrateCommunityCards([community], req.user!.sub);
      res.status(201).json({ success: true, community: hydrated });
    } catch (err) {
      next(err);
    }
  },

  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const params = parseListCommunitiesQuery(req.query as Record<string, unknown>);
      const { rows, total } = await CommunityModel.list(params);
      const communities = await CommunityModel.hydrateCards(rows, req.user?.sub);
      res.json({
        success: true,
        communities,
        total,
        hasMore: params.offset + communities.length < total,
        limit: params.limit,
        offset: params.offset,
      });
    } catch (err) {
      next(err);
    }
  },

  async filters(_req: Request, res: Response, next: NextFunction) {
    try {
      const { countries, categories } = await CommunityModel.getFilters();
      res.json({ success: true, countries, categories });
    } catch (err) {
      next(err);
    }
  },

  async getById(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'communityId');
      const community = await CommunityModel.findById(id);
      if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');
      const [hydrated] = await hydrateCommunityCards([community], req.user?.sub);
      res.json({ success: true, community: hydrated });
    } catch (err) {
      next(err);
    }
  },

  async update(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'communityId');
      const community = await CommunityModel.findById(id);
      if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');
      if (String(community.creator_id) !== req.user!.sub) {
        throw new HttpError(403, 'Only community owner can edit this community', 'FORBIDDEN');
      }
      const patch = updateCommunitySchema.parse(req.body);
      const fields: Record<string, unknown> = {};
      if (patch.name !== undefined) fields.name = patch.name;
      if (patch.description !== undefined) fields.description = patch.description;
      if (patch.category !== undefined) fields.category = patch.category;
      if (patch.coverUrl !== undefined) fields.cover_url = patch.coverUrl;
      if (patch.iconUrl !== undefined) fields.icon_url = patch.iconUrl;
      if (patch.iconColor !== undefined) fields.icon_color = patch.iconColor;
      if (patch.countryCode !== undefined) fields.country_code = patch.countryCode;
      if (patch.location !== undefined) fields.location = patch.location;
      if (patch.isPrivate !== undefined) fields.is_private = patch.isPrivate;
      if (patch.isNsfw !== undefined) fields.is_nsfw = patch.isNsfw;
      const [updated] = await db('communities')
        .where({ id })
        .update({ ...fields, updated_at: db.fn.now() })
        .returning('*');
      const [hydrated] = await hydrateCommunityCards([updated], req.user!.sub);
      res.json({ success: true, community: hydrated });
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'communityId');
      const community = await CommunityModel.findById(id);
      if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');
      if (String(community.creator_id) !== req.user!.sub) {
        throw new HttpError(403, 'Only community owner can delete this community', 'FORBIDDEN');
      }
      await db.transaction(async (trx) => {
        await trx('community_bookmarks').where({ community_id: id }).del();
        await trx('community_join_requests').where({ community_id: id }).del();
        await trx('community_members').where({ community_id: id }).del();
        await trx('communities').where({ id }).del();
      });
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
      if (community.is_private && String(community.creator_id) !== req.user!.sub) {
        throw new HttpError(403, 'This is a private community. Invite or owner approval is required.', 'PRIVATE_COMMUNITY');
      }
      const membersCount = await CommunityModel.join(community.id, req.user!.sub);
      res.json({ success: true, joined: true, communityId: community.id, membersCount });
    } catch (err) {
      next(err);
    }
  },

  async leave(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'communityId');
      const community = await CommunityModel.findById(id);
      if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');
      if (String(community.creator_id) === req.user!.sub) {
        throw new HttpError(400, 'Community owner cannot leave; transfer ownership or delete the community', 'OWNER_CANNOT_LEAVE');
      }
      const membersCount = await CommunityModel.leave(id, req.user!.sub);
      res.json({ success: true, joined: false, communityId: id, membersCount });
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
      const rows = await CommunityModel.listByUser(req.user!.sub);
      const communities = await hydrateCommunityCards(rows as Array<Record<string, unknown>>, req.user!.sub);
      res.json({ success: true, communities });
    } catch (err) {
      next(err);
    }
  },

  async byIdsInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const { ids, viewerId } = z
        .object({ ids: z.array(z.string().uuid()).max(100), viewerId: z.string().uuid().optional() })
        .parse(req.body);
      const rows: Array<Record<string, unknown>> = ids.length > 0 ? await db('communities').whereIn('id', ids) : [];
      const cards = new Map((await hydrateCommunityCards(rows, viewerId)).map((c) => [String(c.id), c]));
      res.json({ communities: ids.map((id) => cards.get(id)).filter(Boolean) });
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
