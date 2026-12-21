import { z } from 'zod';
import { db } from '../config';

export const createPostSchema = z.object({
  type: z.enum(['post', 'short', 'story']).default('post'),
  caption: z.string().max(2200).default(''),
  hashtags: z.array(z.string().max(60)).max(30).default([]),
  mediaIds: z.array(z.string().uuid()).max(10).default([]),
  visibility: z.enum(['public', 'followers', 'private']).default('public'),
});

export const PostModel = {
  async create(data: {
    author_id: string;
    type: string;
    caption: string;
    hashtags: string;
    media_ids: string;
    visibility: string;
  }) {
    const [post] = await db('posts').insert(data).returning('*');
    return post;
  },

  listPublic(limit: number, offset: number) {
    return db('posts')
      .where({ status: 'published', visibility: 'public' })
      .orderBy('created_at', 'desc')
      .limit(limit)
      .offset(offset);
  },

  findPublishedById(id: string) {
    return db('posts').where({ id, status: 'published' }).first();
  },

  findPublishedByIds(postIds: string[]) {
    return db('posts').whereIn('id', postIds).andWhere({ status: 'published' });
  },

  findPublishedByAuthors(authorIds: string[], limit: number) {
    return db('posts')
      .whereIn('author_id', authorIds)
      .andWhere({ status: 'published' })
      .orderBy('created_at', 'desc')
      .limit(limit);
  },

  softDeleteByAuthor(id: string, authorId: string) {
    return db('posts')
      .where({ id, author_id: authorId })
      .update({ status: 'removed', updated_at: db.fn.now() });
  },

  softDeleteById(id: string) {
    return db('posts').where({ id }).update({ status: 'removed', updated_at: db.fn.now() });
  },
};
