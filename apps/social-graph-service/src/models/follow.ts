import { db } from '../config';

export const FollowModel = {
  follow(followerId: string, followingId: string) {
    return db('follows')
      .insert({ follower_id: followerId, following_id: followingId })
      .onConflict(['follower_id', 'following_id'])
      .ignore();
  },

  unfollow(followerId: string, followingId: string) {
    return db('follows').where({ follower_id: followerId, following_id: followingId }).del();
  },

  getFollowers(userId: string, limit: number, offset: number) {
    return db('follows').where({ following_id: userId }).orderBy('created_at', 'desc').limit(limit).offset(offset);
  },

  getFollowing(userId: string, limit: number, offset: number) {
    return db('follows').where({ follower_id: userId }).orderBy('created_at', 'desc').limit(limit).offset(offset);
  },

  getFollowingIds(userId: string, limit = 5000) {
    return db('follows').where({ follower_id: userId }).select('following_id').limit(limit);
  },

  getFollowerIds(userId: string, limit = 10000) {
    return db('follows').where({ following_id: userId }).select('follower_id').limit(limit);
  },

  async getStats(userId: string) {
    const [{ count: followersCount }] = await db('follows').where({ following_id: userId }).count('* as count');
    const [{ count: followingCount }] = await db('follows').where({ follower_id: userId }).count('* as count');
    return {
      followersCount: Number(followersCount || 0),
      followingCount: Number(followingCount || 0),
    };
  },
};
