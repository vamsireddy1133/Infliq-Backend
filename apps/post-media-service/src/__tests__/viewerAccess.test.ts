import { it } from 'node:test';
import assert from 'node:assert/strict';
import type { UserSummary } from '@infliq/shared';
import { filterViewablePosts, type ViewerAccessDeps } from '../services/viewerAccess';

const user = (id: string, isPrivate: boolean): UserSummary => ({ id, username: id, name: id, avatar: null, isVerified: false, isPrivate, accountStatus: 'active' });
const deps: ViewerAccessDeps = {
  loadSummaries: async () => new Map([['open', user('open', false)], ['priv', user('priv', true)]]),
  loadFollowingIds: async (id) => (id === 'follower' ? ['priv'] : []),
  checkCommunity: async (id, userId) => ({ isPrivate: id !== 'pub', isMember: userId === 'member', failed: id === 'err' }),
};
const posts = [
  { id: 'open', author_id: 'open' },
  { id: 'priv', author_id: 'priv' },
  { id: 'deletedAuthor', author_id: 'nobody' },
  { id: 'anon', author_id: 'nobody', is_anonymous: true },
  { id: 'inPublic', author_id: 'open', community_id: 'pub' },
  { id: 'inPrivate', author_id: 'open', community_id: 'club' },
  { id: 'unchecked', author_id: 'open', community_id: 'err' },
];
const seenBy = async (viewer?: string) => (await filterViewablePosts(posts, viewer, deps)).map((p) => p.id);

it('hides private accounts and communities from everyone not allowed in', async () => {
  const base = ['open', 'anon', 'inPublic'];
  assert.deepEqual(await seenBy(), base);
  assert.deepEqual(await seenBy('stranger'), base);
  assert.deepEqual(await seenBy('follower'), ['open', 'priv', 'anon', 'inPublic']);
  assert.deepEqual(await seenBy('member'), [...base, 'inPrivate']);
});

it('always shows people their own posts', async () => {
  assert.ok((await seenBy('priv')).includes('priv'));
});
