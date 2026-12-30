import { z } from 'zod';
import { db } from '../config';

const audienceEnum = z.preprocess(
  (v) => (v === 'following' ? 'followers' : v),
  z.enum(['everyone', 'followers', 'none'])
);

export const updateSocialPrivacySchema = z.object({
  privateAccount: z.boolean().optional(),
  showActivityStatus: z.boolean().optional(),
  connectContacts: z.boolean().optional(),
  whoCanMessage: audienceEnum.optional(),
  whoCanComment: audienceEnum.optional(),
  whoCanTag: audienceEnum.optional(),
});

export const RequestAndPrivacyModel = {
  async createRequest(requesterId: string, recipientId: string) {
    const [req] = await db('follow_requests')
      .insert({ requester_id: requesterId, recipient_id: recipientId, status: 'pending' })
      .onConflict(['requester_id', 'recipient_id'])
      .merge({ status: 'pending', updated_at: db.fn.now() })
      .returning('*');
    return req;
  },

  findRequestById(id: string) {
    return db('follow_requests').where({ id }).first();
  },

  findPendingBetween(requesterId: string, recipientId: string) {
    return db('follow_requests')
      .where({ requester_id: requesterId, recipient_id: recipientId, status: 'pending' })
      .first();
  },

  listIncoming(userId: string, limit = 50) {
    return db('follow_requests')
      .where({ recipient_id: userId, status: 'pending' })
      .orderBy('created_at', 'desc')
      .limit(limit);
  },

  listOutgoing(userId: string, limit = 50) {
    return db('follow_requests')
      .where({ requester_id: userId, status: 'pending' })
      .orderBy('created_at', 'desc')
      .limit(limit);
  },

  acceptRequest(id: string, requesterId: string, recipientId: string) {
    return db.transaction(async (trx) => {
      await trx('follow_requests').where({ id }).update({ status: 'accepted', updated_at: trx.fn.now() });
      await trx('follows')
        .insert({ follower_id: requesterId, following_id: recipientId })
        .onConflict(['follower_id', 'following_id'])
        .ignore();
    });
  },

  rejectRequest(id: string) {
    return db('follow_requests').where({ id }).update({ status: 'rejected', updated_at: db.fn.now() });
  },

  async getOrCreatePrivacy(userId: string) {
    let row = await db('social_privacy_settings').where({ user_id: userId }).first();
    if (!row) {
      [row] = await db('social_privacy_settings')
        .insert({ user_id: userId })
        .onConflict('user_id')
        .merge()
        .returning('*');
    }
    return row;
  },

  async updatePrivacy(userId: string, fields: Record<string, unknown>) {
    await this.getOrCreatePrivacy(userId);
    const [updated] = await db('social_privacy_settings')
      .where({ user_id: userId })
      .update({ ...fields, updated_at: db.fn.now() })
      .returning('*');
    return updated;
  },
};
