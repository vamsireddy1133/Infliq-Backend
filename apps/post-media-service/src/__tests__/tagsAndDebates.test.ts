import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { UserSummary } from '@infliq/shared';
import { createDebateSchema } from '../models/debate';
import { attachTaggedUsers } from '../models/taggedUsers';

const user = (id: string): UserSummary => ({ id, username: `u_${id}`, name: id, avatar: null, isVerified: false, accountStatus: 'active' });

describe('attachTaggedUsers', () => {
  it('resolves ids per post in order, loading each user once', async () => {
    const calls: string[][] = [];
    const out = await attachTaggedUsers(
      [{ id: 1, tagged_user_ids: ['b', 'a'] }, { id: 2, tagged_user_ids: ['a'] }, { id: 3, tagged_user_ids: null }],
      async (ids) => {
        calls.push(ids);
        return new Map(ids.map((i) => [i, user(i)]));
      }
    );
    assert.deepEqual(calls, [['b', 'a']]);
    assert.deepEqual(out.map((p) => p.taggedUsers.map((u) => u.id)), [['b', 'a'], ['a'], []]);
  });

  it('leaves out unknown users and skips the lookup when nobody is tagged', async () => {
    const [p] = await attachTaggedUsers([{ tagged_user_ids: ['gone'] }], async () => new Map());
    assert.deepEqual(p.taggedUsers, []);
    await attachTaggedUsers([{ tagged_user_ids: [] }], async () => assert.fail('should not load'));
  });
});

describe('createDebateSchema options', () => {
  const parse = (options?: string[]) => createDebateSchema.safeParse({ topic: 'A valid topic', options });
  it('refuses duplicates, ignoring case and spaces', () => {
    assert.equal(parse(['Same', 'Same']).success, false);
    assert.equal(parse(['Same', ' same ']).success, false);
  });
  it('accepts different options and keeps the default', () => {
    assert.equal(parse(['Yes', 'No', 'Maybe']).success, true);
    assert.deepEqual(parse().data?.options, ['Agree', 'Disagree']);
  });
  it('refuses blank options', () => assert.equal(parse(['Yes', '  ']).success, false));
});
