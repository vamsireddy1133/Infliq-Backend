import { db } from '../config';

export const ModerationModel = {
  isBlockedBetween(userA: string, userB: string) {
    return db('blocks')
      .where({ blocker_id: userA, blocked_id: userB })
      .orWhere({ blocker_id: userB, blocked_id: userA })
      .first();
  },

  blockAndSeverFollows(blockerId: string, blockedId: string) {
    return db.transaction(async (trx) => {
      await trx('blocks')
        .insert({ blocker_id: blockerId, blocked_id: blockedId })
        .onConflict(['blocker_id', 'blocked_id'])
        .ignore();
      await trx('follows')
        .where({ follower_id: blockerId, following_id: blockedId })
        .orWhere({ follower_id: blockedId, following_id: blockerId })
        .del();
    });
  },

  unblock(blockerId: string, blockedId: string) {
    return db('blocks').where({ blocker_id: blockerId, blocked_id: blockedId }).del();
  },

  mute(muterId: string, mutedId: string) {
    return db('mutes')
      .insert({ muter_id: muterId, muted_id: mutedId })
      .onConflict(['muter_id', 'muted_id'])
      .ignore();
  },

  unmute(muterId: string, mutedId: string) {
    return db('mutes').where({ muter_id: muterId, muted_id: mutedId }).del();
  },
};
