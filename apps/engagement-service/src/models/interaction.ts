import { z } from 'zod';
import { db } from '../config';

export const createCommentSchema = z.object({
  body: z.string().min(1).max(1000),
  parentId: z.string().uuid().optional(),
});

export const InteractionModel = {
  like(postId: string, userId: string) {
    return db('post_likes').insert({ post_id: postId, user_id: userId }).onConflict(['post_id', 'user_id']).ignore();
  },

  unlike(postId: string, userId: string) {
    return db('post_likes').where({ post_id: postId, user_id: userId }).del();
  },

  async countLikes(postId: string): Promise<number> {
    const [{ count }] = await db('post_likes').where({ post_id: postId }).count('* as count');
    return Number(count || 0);
  },

  save(postId: string, userId: string) {
    return db('post_saves').insert({ post_id: postId, user_id: userId }).onConflict(['post_id', 'user_id']).ignore();
  },

  unsave(postId: string, userId: string) {
    return db('post_saves').where({ post_id: postId, user_id: userId }).del();
  },

  async addComment(postId: string, authorId: string, body: string, parentId?: string) {
    const [comment] = await db('comments')
      .insert({ post_id: postId, author_id: authorId, parent_id: parentId || null, body })
      .returning('*');
    return comment;
  },

  listComments(postId: string, limit: number, offset: number) {
    return db('comments')
      .where({ post_id: postId, status: 'active' })
      .orderBy('created_at', 'desc')
      .limit(limit)
      .offset(offset);
  },
};
