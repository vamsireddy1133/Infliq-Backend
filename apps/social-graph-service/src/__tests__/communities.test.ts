import { describe, it, beforeEach, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response, NextFunction } from 'express';
import { HttpError } from '@infliq/shared';
import {
  createCommunitySchema,
  escapeSqlLike,
  parseListCommunitiesQuery,
  updateCommunitySchema,
} from '../models/community';

// Mock config (db + redis) BEFORE importing controllers/model runtime calls
import * as configMod from '../config';
import { communityController } from '../controllers/communityController';
import { socialExtendedController } from '../controllers/socialExtendedController';
import { CommunityModel, hydrateCommunityCards } from '../models/community';

after(async () => {
  try {
    configMod.redis.disconnect();
  } catch {
    // ignore
  }
  try {
    await configMod.db.destroy();
  } catch {
    // ignore
  }
});

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const MOD_ID = '22222222-2222-4222-8222-222222222222';
const MEMBER_ID = '33333333-3333-4333-8333-333333333333';
const OUTSIDER_ID = '44444444-4444-4444-8444-444444444444';
const COMM_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PRIV_COMM_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const REQ_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function mockReq(overrides: Partial<Request> = {}): Request {
  return {
    params: {},
    query: {},
    body: {},
    ...overrides,
  } as unknown as Request;
}

function mockRes() {
  const state: { statusCode: number; body: unknown } = { statusCode: 200, body: undefined };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      state.body = payload;
      return res;
    },
  } as unknown as Response;
  return { res, state };
}

async function runHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>,
  req: Request
): Promise<{ statusCode: number; body: Record<string, unknown>; error?: unknown }> {
  const { res, state } = mockRes();
  let capturedError: unknown;
  const next: NextFunction = (err?: unknown) => {
    capturedError = err;
  };
  await handler(req, res, next);
  return { statusCode: state.statusCode, body: state.body as Record<string, unknown>, error: capturedError };
}

describe('Community validation & query parsing', () => {
  it('trims name and refuses whitespace-only names on create and update', () => {
    const ok = createCommunitySchema.parse({
      name: '  Hyderabad Creators  ',
      iconColor: '#7C3AED',
      countryCode: 'in',
      location: '  Hyderabad, India  ',
      coverUrl: 'https://cdn.example.com/cover.jpg',
      iconUrl: 'https://cdn.example.com/icon.png',
    });
    assert.equal(ok.name, 'Hyderabad Creators');
    assert.equal(ok.countryCode, 'IN');
    assert.equal(ok.location, 'Hyderabad, India');
    assert.equal(ok.iconColor, '#7C3AED');

    assert.throws(() => createCommunitySchema.parse({ name: '     ' }));
    assert.throws(() => updateCommunitySchema.parse({ name: '   ' }));
    assert.throws(() => createCommunitySchema.parse({ name: 'Valid Name', iconColor: 'purple' }));
    assert.throws(() => createCommunitySchema.parse({ name: 'Valid Name', countryCode: 'IND' }));

    const patch = updateCommunitySchema.parse({
      coverUrl: 'https://cdn.example.com/new-cover.jpg',
      iconUrl: null,
      countryCode: 'us',
      location: '   ',
    });
    assert.equal(patch.coverUrl, 'https://cdn.example.com/new-cover.jpg');
    assert.equal(patch.iconUrl, null);
    assert.equal(patch.countryCode, 'US');
    assert.equal(patch.location, null);
  });

  it('escapes % and _ in search text without removing them', () => {
    assert.equal(escapeSqlLike('100%_real\\group'), '100\\%\\_real\\\\group');
    assert.equal(escapeSqlLike('plain'), 'plain');
  });

  it('parses filters, sort, ISO dates and rejects invalid values', () => {
    const parsed = parseListCommunitiesQuery({
      q: '50%_off',
      category: 'Tech',
      country: 'gb',
      location: 'London',
      sort: 'newest',
      createdFrom: '2026-01-01',
      createdTo: '2026-12-31',
      limit: '10',
      offset: '20',
    });
    assert.equal(parsed.q, '50%_off');
    assert.equal(parsed.country, 'GB');
    assert.equal(parsed.sort, 'newest');
    assert.equal(parsed.limit, 10);
    assert.equal(parsed.offset, 20);
    assert.equal(parsed.createdFrom?.toISOString(), '2026-01-01T00:00:00.000Z');
    assert.equal(parsed.createdTo?.toISOString(), '2026-12-31T23:59:59.999Z');

    assert.throws(() => parseListCommunitiesQuery({ sort: 'random' }), HttpError);
    assert.throws(() => parseListCommunitiesQuery({ country: 'INDIA' }), HttpError);
    assert.throws(() => parseListCommunitiesQuery({ createdFrom: 'not-a-date' }), HttpError);
  });
});

describe('Owner (creator_id) bug fixes & access control', () => {
  const samplePublic = {
    id: COMM_ID,
    creator_id: OWNER_ID,
    name: 'Public Group',
    slug: 'public-group-123',
    description: 'desc',
    category: 'General',
    cover_url: null,
    icon_url: null,
    icon_color: '#7C3AED',
    country_code: 'IN',
    location: 'Hyderabad',
    is_nsfw: false,
    is_private: false,
    members_count: 21,
  };

  const samplePrivate = {
    ...samplePublic,
    id: PRIV_COMM_ID,
    name: 'Private Group',
    is_private: true,
  };

  beforeEach(() => {
    mock.restoreAll();
  });

  it('prevents owner from leaving (400 OWNER_CANNOT_LEAVE) using creator_id', async () => {
    mock.method(CommunityModel, 'findById', async () => samplePublic);
    const out = await runHandler(
      communityController.leave,
      mockReq({ params: { id: COMM_ID }, user: { sub: OWNER_ID, username: 'owner', role: 'user', type: 'access' } })
    );
    assert.ok(out.error instanceof HttpError);
    assert.equal((out.error as HttpError).statusCode, 400);
    assert.equal((out.error as HttpError).code, 'OWNER_CANNOT_LEAVE');
  });

  it('blocks non-owner from editing or deleting community (403) using creator_id', async () => {
    mock.method(CommunityModel, 'findById', async () => samplePublic);

    const editOut = await runHandler(
      communityController.update,
      mockReq({
        params: { id: COMM_ID },
        body: { name: 'Hacked' },
        user: { sub: MEMBER_ID, username: 'member', role: 'user', type: 'access' },
      })
    );
    assert.ok(editOut.error instanceof HttpError);
    assert.equal((editOut.error as HttpError).statusCode, 403);

    const delOut = await runHandler(
      communityController.remove,
      mockReq({
        params: { id: COMM_ID },
        user: { sub: MEMBER_ID, username: 'member', role: 'user', type: 'access' },
      })
    );
    assert.ok(delOut.error instanceof HttpError);
    assert.equal((delOut.error as HttpError).statusCode, 403);
  });

  it('blocks non-owner from changing member roles (403) and blocks changing owner role (400)', async () => {
    mock.method(CommunityModel, 'findById', async () => samplePublic);

    const nonOwnerOut = await runHandler(
      socialExtendedController.updateMemberRole,
      mockReq({
        params: { id: COMM_ID, userId: MEMBER_ID },
        body: { role: 'moderator' },
        user: { sub: MOD_ID, username: 'mod', role: 'user', type: 'access' },
      })
    );
    assert.ok(nonOwnerOut.error instanceof HttpError);
    assert.equal((nonOwnerOut.error as HttpError).statusCode, 403);

    const ownerSelfOut = await runHandler(
      socialExtendedController.updateMemberRole,
      mockReq({
        params: { id: COMM_ID, userId: OWNER_ID },
        body: { role: 'member' },
        user: { sub: OWNER_ID, username: 'owner', role: 'user', type: 'access' },
      })
    );
    assert.ok(ownerSelfOut.error instanceof HttpError);
    assert.equal((ownerSelfOut.error as HttpError).statusCode, 400);
  });

  it('refuses kicking the owner (400 BAD_REQUEST) even when called by owner or moderator', async () => {
    mock.method(CommunityModel, 'findById', async () => samplePublic);
    const out = await runHandler(
      socialExtendedController.kickCommunityMember,
      mockReq({
        params: { id: COMM_ID, userId: OWNER_ID },
        user: { sub: OWNER_ID, username: 'owner', role: 'user', type: 'access' },
      })
    );
    assert.ok(out.error instanceof HttpError);
    assert.equal((out.error as HttpError).statusCode, 400);
  });

  it('rejects join request on public community (400) and when already a member (409)', async () => {
    // Case 1: Public community, not yet a member -> 400 PUBLIC_COMMUNITY
    mock.method(CommunityModel, 'findById', async () => samplePublic);
    mock.method(CommunityModel, 'findMember', async () => undefined);
    const pubOut = await runHandler(
      socialExtendedController.requestJoinCommunity,
      mockReq({
        params: { id: COMM_ID },
        user: { sub: OUTSIDER_ID, username: 'outsider', role: 'user', type: 'access' },
      })
    );
    assert.ok(pubOut.error instanceof HttpError);
    assert.equal((pubOut.error as HttpError).statusCode, 400);
    assert.equal((pubOut.error as HttpError).code, 'PUBLIC_COMMUNITY');

    // Case 2: Private community, already a member -> 409 ALREADY_MEMBER
    mock.restoreAll();
    mock.method(CommunityModel, 'findById', async () => samplePrivate);
    mock.method(CommunityModel, 'findMember', async () => ({ community_id: PRIV_COMM_ID, user_id: MEMBER_ID, role: 'member' }));
    const memOut = await runHandler(
      socialExtendedController.requestJoinCommunity,
      mockReq({
        params: { id: PRIV_COMM_ID },
        user: { sub: MEMBER_ID, username: 'member', role: 'user', type: 'access' },
      })
    );
    assert.ok(memOut.error instanceof HttpError);
    assert.equal((memOut.error as HttpError).statusCode, 409);
    assert.equal((memOut.error as HttpError).code, 'ALREADY_MEMBER');
  });

  it('allows owner/moderator to reject a pending request and blocks plain members (403)', async () => {
    let memberRole: string | null = null;
    let joinReqRow: Record<string, unknown> | undefined = {
      id: REQ_ID,
      community_id: PRIV_COMM_ID,
      user_id: OUTSIDER_ID,
      status: 'pending',
    };
    let updatedStatus: string | null = null;

    mock.method(CommunityModel, 'findById', async () => samplePrivate);
    mock.method(CommunityModel, 'findMember', async () => (memberRole ? { role: memberRole } : undefined));
    mock.method(CommunityModel, 'findJoinRequest', async () => joinReqRow);
    mock.method(CommunityModel, 'updateJoinRequestStatus', async (_reqId: string, status: 'approved' | 'rejected') => {
      updatedStatus = status;
      return 1;
    });

    // Plain member gets 403
    memberRole = 'member';
    const denied = await runHandler(
      socialExtendedController.rejectCommunityRequest,
      mockReq({
        params: { id: PRIV_COMM_ID, reqId: REQ_ID },
        user: { sub: MEMBER_ID, username: 'member', role: 'user', type: 'access' },
      })
    );
    assert.ok(denied.error instanceof HttpError);
    assert.equal((denied.error as HttpError).statusCode, 403);

    // Moderator succeeds
    memberRole = 'moderator';
    const ok = await runHandler(
      socialExtendedController.rejectCommunityRequest,
      mockReq({
        params: { id: PRIV_COMM_ID, reqId: REQ_ID },
        user: { sub: MOD_ID, username: 'mod', role: 'user', type: 'access' },
      })
    );
    assert.equal(ok.error, undefined);
    assert.equal(ok.body.rejected, true);
    assert.equal(ok.body.requestId, REQ_ID);
    assert.equal(updatedStatus, 'rejected');

    // Already rejected -> 404
    joinReqRow = { ...joinReqRow, status: 'rejected' };
    const missing = await runHandler(
      socialExtendedController.rejectCommunityRequest,
      mockReq({
        params: { id: PRIV_COMM_ID, reqId: REQ_ID },
        user: { sub: OWNER_ID, username: 'owner', role: 'user', type: 'access' },
      })
    );
    assert.ok(missing.error instanceof HttpError);
    assert.equal((missing.error as HttpError).statusCode, 404);
  });

  it('cancels own pending join request (DELETE /:id/requests/me) and returns 404 when none exists', async () => {
    let deleteCount = 1;
    mock.method(CommunityModel, 'findById', async () => samplePrivate);
    mock.method(CommunityModel, 'cancelPendingJoinRequest', async () => deleteCount);

    const ok = await runHandler(
      socialExtendedController.cancelMyCommunityRequest,
      mockReq({
        params: { id: PRIV_COMM_ID },
        user: { sub: OUTSIDER_ID, username: 'outsider', role: 'user', type: 'access' },
      })
    );
    assert.equal(ok.error, undefined);
    assert.equal(ok.body.cancelled, true);
    assert.equal(ok.body.communityId, PRIV_COMM_ID);

    deleteCount = 0;
    const notFound = await runHandler(
      socialExtendedController.cancelMyCommunityRequest,
      mockReq({
        params: { id: PRIV_COMM_ID },
        user: { sub: OUTSIDER_ID, username: 'outsider', role: 'user', type: 'access' },
      })
    );
    assert.ok(notFound.error instanceof HttpError);
    assert.equal((notFound.error as HttpError).statusCode, 404);
  });
});

describe('Card hydration: previews, counts, privacy, viewer state, batching', () => {
  const publicRow = {
    id: COMM_ID,
    creator_id: OWNER_ID,
    name: 'Public Group',
    slug: 'public-group',
    description: 'desc',
    category: 'Tech',
    cover_url: 'https://cdn.example.com/c.jpg',
    icon_url: 'https://cdn.example.com/i.png',
    icon_color: '#7C3AED',
    country_code: 'IN',
    location: 'Hyderabad',
    is_nsfw: false,
    is_private: false,
    members_count: 21,
  };

  const privateRow = {
    ...publicRow,
    id: PRIV_COMM_ID,
    name: 'Private Group',
    is_private: true,
    members_count: 10,
  };

  it('returns signed-out defaults, hides private memberPreview, and computes moreMembersCount = 18', async () => {
    let rawCalls = 0;
    const fakeDb = ((_table: string) => {
      throw new Error('Should not query viewer tables when signed out');
    }) as unknown as typeof configMod.db;
    (fakeDb as unknown as Record<string, unknown>).raw = async () => {
      rawCalls += 1;
      return {
        rows: [
          { community_id: COMM_ID, user_id: OWNER_ID },
          { community_id: COMM_ID, user_id: MOD_ID },
          { community_id: COMM_ID, user_id: MEMBER_ID },
          { community_id: PRIV_COMM_ID, user_id: OWNER_ID },
        ],
      };
    };

    const fakeRedis = {
      mget: async () => [
        JSON.stringify({ id: OWNER_ID, username: 'owner', name: 'Owner', avatar: 'https://a/1.jpg', isVerified: true, accountStatus: 'active' }),
        JSON.stringify({ id: MOD_ID, username: 'mod', name: 'Mod', avatar: null, isVerified: false, accountStatus: 'active' }),
        JSON.stringify({ id: MEMBER_ID, username: 'member', name: 'Member', avatar: 'https://a/3.jpg', isVerified: false, accountStatus: 'active' }),
      ],
    } as unknown as typeof configMod.redis;

    const cards = await hydrateCommunityCards([publicRow, privateRow], undefined, { db: fakeDb, redis: fakeRedis });
    assert.equal(rawCalls, 1, 'Previews must be loaded in a single batch query');
    assert.equal(cards.length, 2);

    // Public card for signed-out viewer
    const pub = cards[0];
    assert.equal(pub.membersCount, 21);
    assert.equal(pub.memberPreview.length, 3);
    assert.equal(pub.moreMembersCount, 18);
    assert.equal(pub.isMember, false);
    assert.equal(pub.isBookmarked, false);
    assert.equal(pub.role, null);
    assert.equal(pub.joinStatus, 'none');
    assert.equal(pub.countryCode, 'IN');
    assert.equal(pub.iconColor, '#7C3AED');

    // Private card for signed-out viewer -> empty memberPreview
    const priv = cards[1];
    assert.deepEqual(priv.memberPreview, []);
    assert.equal(priv.moreMembersCount, 10);
    assert.equal(priv.isMember, false);
    assert.equal(priv.joinStatus, 'none');
  });

  it('hydrates viewer state (joined, pending, bookmarked) and shows private memberPreview only to members', async () => {
    const fakeDb = ((table: string) => {
      return {
        where: () => ({
          whereIn: () => ({
            select: async () => {
              if (table === 'community_members') {
                return [{ community_id: COMM_ID, role: 'moderator' }];
              }
              if (table === 'community_bookmarks') {
                return [{ community_id: COMM_ID }, { community_id: PRIV_COMM_ID }];
              }
              if (table === 'community_join_requests') {
                return [{ community_id: PRIV_COMM_ID }];
              }
              return [];
            },
          }),
        }),
      };
    }) as unknown as typeof configMod.db;
    (fakeDb as unknown as Record<string, unknown>).raw = async () => ({
      rows: [
        { community_id: COMM_ID, user_id: OWNER_ID },
        { community_id: PRIV_COMM_ID, user_id: OWNER_ID },
      ],
    });

    const fakeRedis = {
      mget: async () => [
        JSON.stringify({ id: OWNER_ID, username: 'owner', name: 'Owner', avatar: null, isVerified: false, accountStatus: 'active' }),
      ],
    } as unknown as typeof configMod.redis;

    const cards = await hydrateCommunityCards([publicRow, privateRow], MOD_ID, { db: fakeDb, redis: fakeRedis });

    // Joined public community as moderator + bookmarked
    assert.equal(cards[0].isMember, true);
    assert.equal(cards[0].role, 'moderator');
    assert.equal(cards[0].joinStatus, 'joined');
    assert.equal(cards[0].isBookmarked, true);
    assert.equal(cards[0].memberPreview.length, 1);

    // Private community where viewer has a pending request -> still not a member, memberPreview hidden
    assert.equal(cards[1].isMember, false);
    assert.equal(cards[1].role, null);
    assert.equal(cards[1].joinStatus, 'pending');
    assert.equal(cards[1].isBookmarked, true);
    assert.deepEqual(cards[1].memberPreview, []);
  });

  it('returns total and hasMore from GET /api/social/communities and facets from GET /filters', async () => {
    mock.method(CommunityModel, 'list', async () => ({ rows: [publicRow], total: 5 }));
    mock.method(CommunityModel, 'hydrateCards', async (rows) =>
      rows.map((r) => ({
        ...r,
        iconUrl: null,
        iconColor: '#7C3AED',
        coverUrl: null,
        countryCode: 'IN',
        location: 'Hyderabad',
        membersCount: 21,
        memberPreview: [],
        moreMembersCount: 21,
        isMember: false,
        isBookmarked: false,
        role: null,
        joinStatus: 'none' as const,
      }))
    );
    mock.method(CommunityModel, 'getFilters', async () => ({
      countries: [{ code: 'IN', count: 3 }],
      categories: [{ name: 'Tech', count: 2 }],
    }));

    const listOut = await runHandler(communityController.list, mockReq({ query: { limit: '1', offset: '0' } }));
    assert.equal(listOut.error, undefined);
    assert.equal(listOut.body.total, 5);
    assert.equal(listOut.body.hasMore, true);

    const filterOut = await runHandler(communityController.filters, mockReq());
    assert.equal(filterOut.error, undefined);
    assert.deepEqual(filterOut.body.countries, [{ code: 'IN', count: 3 }]);
    assert.deepEqual(filterOut.body.categories, [{ name: 'Tech', count: 2 }]);
  });
});
