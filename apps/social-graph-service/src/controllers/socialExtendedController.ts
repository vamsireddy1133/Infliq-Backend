import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { assertUuid, getUserSummaries, HttpError } from '@infliq/shared';
import { db, redis } from '../config';
import { CommunityModel, hydrateCommunityCards } from '../models/community';
import { FollowModel } from '../models/follow';
import { ModerationModel } from '../models/moderation';

const AUTH_SERVICE_URL = (process.env.AUTH_SERVICE_URL || 'http://auth-user-service:3001').replace(/\/$/, '');

async function assertCommunityModerator(communityId: string, userId: string) {
  const community = await CommunityModel.findById(communityId);
  if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');
  if (String(community.creator_id) === userId) return community;
  const member = await CommunityModel.findMember(communityId, userId);
  if (!member || (member.role !== 'owner' && member.role !== 'admin' && member.role !== 'moderator')) {
    throw new HttpError(403, 'Moderator or owner access required', 'FORBIDDEN');
  }
  return community;
}

export const socialExtendedController = {
  // ===== #9 CLOSE FRIENDS =====
  async listCloseFriends(req: Request, res: Response, next: NextFunction) {
    try {
      const rows = await db('close_friends').where({ user_id: req.user!.sub }).orderBy('created_at', 'desc').limit(200);
      const ids = rows.map((r: Record<string, unknown>) => String(r.friend_id));
      const summaries = await getUserSummaries(redis, ids);
      res.json({ success: true, count: ids.length, closeFriends: ids.map((id) => summaries.get(id) || { id }) });
    } catch (err) {
      next(err);
    }
  },

  async addCloseFriend(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.sub;
      const friendId = assertUuid(req.params.targetUserId, 'targetUserId');
      if (userId === friendId) throw new HttpError(400, 'Cannot add yourself', 'BAD_REQUEST');
      await db('close_friends').insert({ user_id: userId, friend_id: friendId }).onConflict(['user_id', 'friend_id']).ignore();
      res.status(201).json({ success: true, closeFriend: true, targetUserId: friendId });
    } catch (err) {
      next(err);
    }
  },

  async removeCloseFriend(req: Request, res: Response, next: NextFunction) {
    try {
      const friendId = assertUuid(req.params.targetUserId, 'targetUserId');
      await db('close_friends').where({ user_id: req.user!.sub, friend_id: friendId }).del();
      res.json({ success: true, closeFriend: false, targetUserId: friendId });
    } catch (err) {
      next(err);
    }
  },

  // ===== #10 RESTRICTED ACCOUNTS =====
  async listRestricted(req: Request, res: Response, next: NextFunction) {
    try {
      const rows = await db('restricted_users').where({ user_id: req.user!.sub }).orderBy('created_at', 'desc').limit(200);
      const ids = rows.map((r: Record<string, unknown>) => String(r.restricted_id));
      const summaries = await getUserSummaries(redis, ids);
      res.json({ success: true, count: ids.length, restricted: ids.map((id) => summaries.get(id) || { id }) });
    } catch (err) {
      next(err);
    }
  },

  async restrictUser(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.sub;
      const targetId = assertUuid(req.params.targetUserId, 'targetUserId');
      if (userId === targetId) throw new HttpError(400, 'Cannot restrict yourself', 'BAD_REQUEST');
      await db('restricted_users').insert({ user_id: userId, restricted_id: targetId }).onConflict(['user_id', 'restricted_id']).ignore();
      res.status(201).json({ success: true, restricted: true, targetUserId: targetId });
    } catch (err) {
      next(err);
    }
  },

  async unrestrictUser(req: Request, res: Response, next: NextFunction) {
    try {
      const targetId = assertUuid(req.params.targetUserId, 'targetUserId');
      await db('restricted_users').where({ user_id: req.user!.sub, restricted_id: targetId }).del();
      res.json({ success: true, restricted: false, targetUserId: targetId });
    } catch (err) {
      next(err);
    }
  },

  // ===== #11 SUGGESTED / POPULAR CREATORS =====
  async getSuggestions(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.sub;
      const limit = Math.min(Number(req.query.limit || 15), 50);
      const [followingRows, blockedIds, usersRes] = await Promise.all([
        FollowModel.getFollowingIds(userId),
        ModerationModel.getAllBlockedIds(userId),
        fetch(`${AUTH_SERVICE_URL}/api/users?limit=60&excludeSelf=false`, { signal: AbortSignal.timeout(4000) })
          .then((r) => (r.ok ? r.json() : { users: [] }))
          .catch(() => ({ users: [] })),
      ]);

      const exclude = new Set([
        userId,
        ...followingRows.map((r: Record<string, unknown>) => String(r.following_id)),
        ...blockedIds,
      ]);

      const allUsers = ((usersRes as { users?: Array<Record<string, unknown>> }).users || []).filter(
        (u) => !exclude.has(String(u.id))
      );

      // Rank by follower count + verified status
      const candidateIds = allUsers.map((u) => String(u.id));
      const followerCounts = candidateIds.length
        ? await db('follows').select('following_id').count('* as cnt').whereIn('following_id', candidateIds).groupBy('following_id')
        : [];
      const countMap = new Map<string, number>();
      for (const r of followerCounts as Array<{ following_id: string; cnt: string | number }>) {
        countMap.set(String(r.following_id), Number(r.cnt || 0));
      }

      const suggestions = allUsers
        .map((u): Record<string, unknown> & { followersCount: number; isVerified: boolean } => ({
          ...u,
          isVerified: Boolean(u.isVerified),
          followersCount: countMap.get(String(u.id)) ?? 0,
        }))
        .sort((a, b) => {
          const scoreA = a.followersCount + (a.isVerified ? 50 : 0);
          const scoreB = b.followersCount + (b.isVerified ? 50 : 0);
          return scoreB - scoreA;
        })
        .slice(0, limit);

      res.json({ success: true, suggestions });
    } catch (err) {
      next(err);
    }
  },

  // ===== #21 COMMUNITY BOOKMARKS =====
  async bookmarkCommunity(req: Request, res: Response, next: NextFunction) {
    try {
      const communityId = assertUuid(req.params.id, 'communityId');
      const community = await CommunityModel.findById(communityId);
      if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');
      await db('community_bookmarks')
        .insert({ user_id: req.user!.sub, community_id: communityId })
        .onConflict(['user_id', 'community_id'])
        .ignore();
      res.status(201).json({ success: true, bookmarked: true, communityId });
    } catch (err) {
      next(err);
    }
  },

  async unbookmarkCommunity(req: Request, res: Response, next: NextFunction) {
    try {
      const communityId = assertUuid(req.params.id, 'communityId');
      await db('community_bookmarks').where({ user_id: req.user!.sub, community_id: communityId }).del();
      res.json({ success: true, bookmarked: false, communityId });
    } catch (err) {
      next(err);
    }
  },

  async listBookmarkedCommunities(req: Request, res: Response, next: NextFunction) {
    try {
      const rows = await db('community_bookmarks as cb')
        .join('communities as c', 'cb.community_id', 'c.id')
        .where('cb.user_id', req.user!.sub)
        .select('c.*', 'cb.created_at as bookmarked_at')
        .orderBy('cb.created_at', 'desc')
        .limit(100);
      const communities = await hydrateCommunityCards(rows as Array<Record<string, unknown>>, req.user!.sub);
      res.json({ success: true, communities });
    } catch (err) {
      next(err);
    }
  },

  // ===== #22 PRIVATE COMMUNITY JOIN REQUESTS & MODERATION =====
  async requestJoinCommunity(req: Request, res: Response, next: NextFunction) {
    try {
      const communityId = assertUuid(req.params.id, 'communityId');
      const community = await CommunityModel.findById(communityId);
      if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');

      const existingMember = await CommunityModel.findMember(communityId, req.user!.sub);
      if (existingMember) {
        throw new HttpError(409, 'You are already a member of this community', 'ALREADY_MEMBER');
      }
      if (!community.is_private) {
        throw new HttpError(
          400,
          'This community is public; use POST /api/social/communities/:id/join instead',
          'PUBLIC_COMMUNITY'
        );
      }

      const request = await CommunityModel.upsertJoinRequest(communityId, req.user!.sub);
      res.status(201).json({ success: true, request });
    } catch (err) {
      next(err);
    }
  },

  async cancelMyCommunityRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const communityId = assertUuid(req.params.id, 'communityId');
      const community = await CommunityModel.findById(communityId);
      if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');

      const deleted = await CommunityModel.cancelPendingJoinRequest(communityId, req.user!.sub);
      if (!deleted) {
        throw new HttpError(404, 'No pending join request found', 'NOT_FOUND');
      }
      res.json({ success: true, cancelled: true, communityId });
    } catch (err) {
      next(err);
    }
  },

  async listCommunityRequests(req: Request, res: Response, next: NextFunction) {
    try {
      const communityId = assertUuid(req.params.id, 'communityId');
      await assertCommunityModerator(communityId, req.user!.sub);
      const rows = await db('community_join_requests')
        .where({ community_id: communityId, status: 'pending' })
        .orderBy('created_at', 'desc')
        .limit(100);
      const summaries = await getUserSummaries(redis, rows.map((r: Record<string, unknown>) => String(r.user_id)));
      res.json({
        success: true,
        requests: rows.map((r: Record<string, unknown>) => ({ ...r, user: summaries.get(String(r.user_id)) || null })),
      });
    } catch (err) {
      next(err);
    }
  },

  async approveCommunityRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const communityId = assertUuid(req.params.id, 'communityId');
      const reqId = assertUuid(req.params.reqId, 'requestId');
      await assertCommunityModerator(communityId, req.user!.sub);

      const joinReq = await CommunityModel.findJoinRequest(reqId, communityId);
      if (!joinReq || joinReq.status !== 'pending') {
        throw new HttpError(404, 'Pending join request not found', 'NOT_FOUND');
      }

      await CommunityModel.updateJoinRequestStatus(reqId, 'approved');
      const membersCount = await CommunityModel.join(communityId, String(joinReq.user_id));
      res.json({ success: true, approved: true, userId: joinReq.user_id, membersCount });
    } catch (err) {
      next(err);
    }
  },

  async rejectCommunityRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const communityId = assertUuid(req.params.id, 'communityId');
      const reqId = assertUuid(req.params.reqId, 'requestId');
      await assertCommunityModerator(communityId, req.user!.sub);

      const joinReq = await CommunityModel.findJoinRequest(reqId, communityId);
      if (!joinReq || joinReq.status !== 'pending') {
        throw new HttpError(404, 'Pending join request not found', 'NOT_FOUND');
      }

      await CommunityModel.updateJoinRequestStatus(reqId, 'rejected');
      res.json({ success: true, rejected: true, requestId: reqId, userId: joinReq.user_id });
    } catch (err) {
      next(err);
    }
  },

  async updateMemberRole(req: Request, res: Response, next: NextFunction) {
    try {
      const communityId = assertUuid(req.params.id, 'communityId');
      const targetUserId = assertUuid(req.params.userId, 'userId');
      const community = await CommunityModel.findById(communityId);
      if (!community) throw new HttpError(404, 'Community not found', 'NOT_FOUND');
      if (String(community.creator_id) !== req.user!.sub) {
        throw new HttpError(403, 'Only community owner can change member roles', 'FORBIDDEN');
      }
      if (String(community.creator_id) === targetUserId) {
        throw new HttpError(400, 'Cannot change community owner role', 'BAD_REQUEST');
      }
      const { role } = z.object({ role: z.enum(['member', 'moderator', 'admin']) }).parse(req.body);
      const updated = await db('community_members')
        .where({ community_id: communityId, user_id: targetUserId })
        .update({ role });
      if (!updated) throw new HttpError(404, 'Member not found', 'NOT_FOUND');
      res.json({ success: true, userId: targetUserId, role });
    } catch (err) {
      next(err);
    }
  },

  async kickCommunityMember(req: Request, res: Response, next: NextFunction) {
    try {
      const communityId = assertUuid(req.params.id, 'communityId');
      const targetUserId = assertUuid(req.params.userId, 'userId');
      const community = await assertCommunityModerator(communityId, req.user!.sub);
      if (String(community.creator_id) === targetUserId) {
        throw new HttpError(400, 'Cannot remove community owner', 'BAD_REQUEST');
      }
      const membersCount = await CommunityModel.leave(communityId, targetUserId);
      res.json({ success: true, removed: true, userId: targetUserId, membersCount });
    } catch (err) {
      next(err);
    }
  },
};
