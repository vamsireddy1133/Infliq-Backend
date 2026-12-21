import { z } from 'zod';
import { db } from '../config';

export const createCommunitySchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(1000).default(''),
  category: z.string().min(2).max(60).default('General'),
  coverUrl: z.string().url().nullable().optional(),
  isNsfw: z.boolean().default(false),
  isPrivate: z.boolean().default(false),
});

export const CommunityModel = {
  async create(creatorId: string, data: z.infer<typeof createCommunitySchema>, slug: string) {
    return db.transaction(async (trx) => {
      const [community] = await trx('communities')
        .insert({
          creator_id: creatorId,
          name: data.name,
          slug,
          description: data.description,
          category: data.category,
          cover_url: data.coverUrl || null,
          is_nsfw: data.isNsfw,
          is_private: data.isPrivate,
          members_count: 1,
        })
        .returning('*');
      await trx('community_members').insert({
        community_id: community.id,
        user_id: creatorId,
        role: 'owner',
      });
      return community;
    });
  },

  list(params: { category?: string; q?: string; limit: number; offset: number }) {
    const query = db('communities').orderBy('members_count', 'desc').limit(params.limit).offset(params.offset);
    if (params.category) query.where({ category: params.category });
    if (params.q) query.whereILike('name', `%${params.q.replace(/[%_]/g, '')}%`);
    return query;
  },

  findById(id: string) {
    return db('communities').where({ id }).first();
  },

  async join(communityId: string, userId: string) {
    return db.transaction(async (trx) => {
      const inserted = await trx('community_members')
        .insert({ community_id: communityId, user_id: userId, role: 'member' })
        .onConflict(['community_id', 'user_id'])
        .ignore()
        .returning('*');
      if (inserted.length > 0) {
        await trx('communities').where({ id: communityId }).increment('members_count', 1);
      }
    });
  },

  async leave(communityId: string, userId: string) {
    return db.transaction(async (trx) => {
      const deleted = await trx('community_members')
        .where({ community_id: communityId, user_id: userId })
        .andWhereNot({ role: 'owner' })
        .del();
      if (deleted > 0) {
        await trx('communities').where({ id: communityId }).decrement('members_count', 1);
      }
    });
  },

  listMembers(communityId: string, limit: number, offset: number) {
    return db('community_members')
      .where({ community_id: communityId })
      .orderBy('joined_at', 'desc')
      .limit(limit)
      .offset(offset);
  },

  listByUser(userId: string) {
    return db('communities')
      .join('community_members', 'communities.id', 'community_members.community_id')
      .where('community_members.user_id', userId)
      .select('communities.*', 'community_members.role as member_role')
      .orderBy('community_members.joined_at', 'desc');
  },
};
