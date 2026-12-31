import { z } from 'zod';
import { getUserSummaries, HttpError } from '@infliq/shared';
import { db, redis } from '../config';

export const HEX_COLOR_REGEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
export const ISO_COUNTRY_REGEX = /^[A-Za-z]{2}$/;
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function escapeSqlLike(input: string): string {
  return input.replace(/[\\%_]/g, '\\$&');
}

const optionalTrimmedNullableLocation = z
  .string()
  .trim()
  .max(120)
  .transform((v) => (v.length > 0 ? v : null))
  .nullable()
  .optional();

const optionalHexColor = z
  .string()
  .trim()
  .regex(HEX_COLOR_REGEX, 'iconColor must be a valid hex color (e.g. #7C3AED)')
  .nullable()
  .optional();

const optionalCountryCode = z
  .string()
  .trim()
  .regex(ISO_COUNTRY_REGEX, 'countryCode must be a 2-letter ISO country code')
  .transform((v) => v.toUpperCase())
  .nullable()
  .optional();

export const createCommunitySchema = z.object({
  name: z.string().trim().min(2, 'Community name must be at least 2 characters').max(120),
  description: z.string().max(1000).default(''),
  category: z.string().trim().min(2).max(60).default('General'),
  coverUrl: z.string().url().nullable().optional(),
  iconUrl: z.string().url().nullable().optional(),
  iconColor: optionalHexColor,
  countryCode: optionalCountryCode,
  location: optionalTrimmedNullableLocation,
  isNsfw: z.boolean().default(false),
  isPrivate: z.boolean().default(false),
});

export const updateCommunitySchema = z.object({
  name: z.string().trim().min(2, 'Community name must be at least 2 characters').max(120).optional(),
  description: z.string().max(1000).optional(),
  category: z.string().trim().min(2).max(60).optional(),
  coverUrl: z.string().url().nullable().optional(),
  iconUrl: z.string().url().nullable().optional(),
  iconColor: optionalHexColor,
  countryCode: optionalCountryCode,
  location: optionalTrimmedNullableLocation,
  isPrivate: z.boolean().optional(),
  isNsfw: z.boolean().optional(),
});

export type CommunitySort = 'popular' | 'newest' | 'name';

export interface ListCommunitiesParams {
  category?: string;
  q?: string;
  country?: string;
  location?: string;
  sort: CommunitySort;
  createdFrom?: Date;
  createdTo?: Date;
  limit: number;
  offset: number;
}

export interface CommunityMemberPreview {
  id: string;
  username: string;
  name: string;
  avatar: string | null;
}

export type CommunityRole = 'owner' | 'admin' | 'moderator' | 'member' | null;
export type CommunityJoinStatus = 'none' | 'pending' | 'joined';

export interface HydratedCommunityCard extends Record<string, unknown> {
  iconUrl: string | null;
  iconColor: string | null;
  coverUrl: string | null;
  countryCode: string | null;
  location: string | null;
  membersCount: number;
  memberPreview: CommunityMemberPreview[];
  moreMembersCount: number;
  isMember: boolean;
  isBookmarked: boolean;
  role: CommunityRole;
  joinStatus: CommunityJoinStatus;
}

export function parseIsoDateParam(raw: unknown, fieldName: string, endOfDayIfDateOnly = false): Date | undefined {
  if (raw === undefined || raw === null || String(raw).trim() === '') return undefined;
  const str = String(raw).trim();
  const normalized = endOfDayIfDateOnly && DATE_ONLY_REGEX.test(str) ? `${str}T23:59:59.999Z` : str;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    throw new HttpError(400, `${fieldName} must be a valid ISO date`, 'VALIDATION_ERROR');
  }
  return parsed;
}

export function parseListCommunitiesQuery(query: Record<string, unknown>): ListCommunitiesParams {
  const limitRaw = query.limit !== undefined ? Number(query.limit) : 25;
  const offsetRaw = query.offset !== undefined ? Number(query.offset) : 0;
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 100) : 25;
  const offset = Number.isFinite(offsetRaw) ? Math.max(Math.trunc(offsetRaw), 0) : 0;

  const sortRaw = query.sort !== undefined && String(query.sort).trim() !== '' ? String(query.sort).trim() : 'popular';
  if (sortRaw !== 'popular' && sortRaw !== 'newest' && sortRaw !== 'name') {
    throw new HttpError(400, 'sort must be one of: popular, newest, name', 'VALIDATION_ERROR');
  }

  let country: string | undefined;
  if (query.country !== undefined && String(query.country).trim() !== '') {
    const c = String(query.country).trim();
    if (!ISO_COUNTRY_REGEX.test(c)) {
      throw new HttpError(400, 'country must be a 2-letter ISO country code', 'VALIDATION_ERROR');
    }
    country = c.toUpperCase();
  }

  const category = query.category && String(query.category).trim() ? String(query.category).trim() : undefined;
  const q = query.q && String(query.q).trim() ? String(query.q).trim() : undefined;
  const location = query.location && String(query.location).trim() ? String(query.location).trim() : undefined;
  const createdFrom = parseIsoDateParam(query.createdFrom, 'createdFrom', false);
  const createdTo = parseIsoDateParam(query.createdTo, 'createdTo', true);

  return { category, q, country, location, sort: sortRaw, createdFrom, createdTo, limit, offset };
}

export async function hydrateCommunityCards(
  rows: Array<Record<string, unknown>>,
  viewerId?: string,
  deps: { db: typeof db; redis: typeof redis } = { db, redis }
): Promise<HydratedCommunityCard[]> {
  if (rows.length === 0) return [];

  const communityIds = rows.map((r) => String(r.id));

  // Batch 1: top-3 member IDs per community in a single window-function query
  const previewQuery = deps.db
    .raw(
      `
      SELECT community_id, user_id
      FROM (
        SELECT community_id, user_id,
               ROW_NUMBER() OVER (
                 PARTITION BY community_id
                 ORDER BY CASE WHEN role = 'owner' THEN 0 ELSE 1 END, joined_at ASC
               ) AS rn
        FROM community_members
        WHERE community_id = ANY(?::uuid[])
      ) ranked
      WHERE rn <= 3
      ORDER BY community_id, rn ASC
      `,
      [communityIds]
    )
    .then((res) => (res.rows || []) as Array<{ community_id: string; user_id: string }>);

  // Batch 2-4: viewer state in parallel (only when signed in)
  const viewerMembersQuery = viewerId
    ? deps.db('community_members')
        .where({ user_id: viewerId })
        .whereIn('community_id', communityIds)
        .select('community_id', 'role')
    : Promise.resolve([] as Array<{ community_id: string; role: string }>);

  const viewerBookmarksQuery = viewerId
    ? deps.db('community_bookmarks')
        .where({ user_id: viewerId })
        .whereIn('community_id', communityIds)
        .select('community_id')
    : Promise.resolve([] as Array<{ community_id: string }>);

  const viewerPendingQuery = viewerId
    ? deps.db('community_join_requests')
        .where({ user_id: viewerId, status: 'pending' })
        .whereIn('community_id', communityIds)
        .select('community_id')
    : Promise.resolve([] as Array<{ community_id: string }>);

  const [previewRows, memberRows, bookmarkRows, pendingRows] = await Promise.all([
    previewQuery,
    viewerMembersQuery,
    viewerBookmarksQuery,
    viewerPendingQuery,
  ]);

  const previewIdsByCommunity = new Map<string, string[]>();
  const allPreviewUserIds: string[] = [];
  for (const r of previewRows) {
    const cid = String(r.community_id);
    const uid = String(r.user_id);
    const list = previewIdsByCommunity.get(cid) || [];
    if (list.length < 3) {
      list.push(uid);
      previewIdsByCommunity.set(cid, list);
      allPreviewUserIds.push(uid);
    }
  }

  const summaries = allPreviewUserIds.length > 0 ? await getUserSummaries(deps.redis, allPreviewUserIds) : new Map();

  const viewerRoleMap = new Map<string, Exclude<CommunityRole, null>>();
  for (const m of memberRows) {
    const roleVal = String(m.role) as Exclude<CommunityRole, null>;
    viewerRoleMap.set(String(m.community_id), roleVal);
  }
  const bookmarkSet = new Set(bookmarkRows.map((b) => String(b.community_id)));
  const pendingSet = new Set(pendingRows.map((p) => String(p.community_id)));

  return rows.map((row) => {
    const id = String(row.id);
    const isPrivate = Boolean(row.is_private);
    const membersCount = Math.max(0, Number(row.members_count ?? 0));

    let role: CommunityRole = null;
    let isMember = false;
    let isBookmarked = false;
    let joinStatus: CommunityJoinStatus = 'none';

    if (viewerId) {
      const mappedRole = viewerRoleMap.get(id) || (String(row.creator_id) === viewerId ? 'owner' : null);
      role = mappedRole;
      isMember = Boolean(mappedRole);
      isBookmarked = bookmarkSet.has(id);
      joinStatus = isMember ? 'joined' : pendingSet.has(id) ? 'pending' : 'none';
    }

    const memberPreview: CommunityMemberPreview[] =
      isPrivate && !isMember
        ? []
        : (previewIdsByCommunity.get(id) || []).slice(0, 3).map((uid) => {
            const summary = summaries.get(uid);
            return {
              id: uid,
              username: summary?.username ?? '',
              name: summary?.name ?? '',
              avatar: summary?.avatar ?? null,
            };
          });

    const moreMembersCount = Math.max(0, membersCount - memberPreview.length);
    const countryCode = row.country_code ? String(row.country_code).trim().toUpperCase() : null;

    return {
      ...row,
      country_code: countryCode,
      iconUrl: row.icon_url ? String(row.icon_url) : null,
      iconColor: row.icon_color ? String(row.icon_color) : null,
      coverUrl: row.cover_url ? String(row.cover_url) : null,
      countryCode,
      location: row.location ? String(row.location) : null,
      membersCount,
      memberPreview,
      moreMembersCount,
      isMember,
      isBookmarked,
      role,
      joinStatus,
    };
  });
}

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
          cover_url: data.coverUrl ?? null,
          icon_url: data.iconUrl ?? null,
          icon_color: data.iconColor ?? null,
          country_code: data.countryCode ?? null,
          location: data.location ?? null,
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

  async list(params: ListCommunitiesParams): Promise<{ rows: Array<Record<string, unknown>>; total: number }> {
    const baseQuery = db('communities');
    if (params.category) {
      baseQuery.whereRaw('LOWER(category) = LOWER(?)', [params.category]);
    }
    if (params.country) {
      baseQuery.where('country_code', params.country);
    }
    if (params.location) {
      const escapedLoc = `%${escapeSqlLike(params.location)}%`;
      baseQuery.whereRaw("location ILIKE ? ESCAPE '\\'", [escapedLoc]);
    }
    if (params.q) {
      const escapedQ = `%${escapeSqlLike(params.q)}%`;
      baseQuery.where(function applySearch() {
        this.whereRaw("name ILIKE ? ESCAPE '\\'", [escapedQ]).orWhereRaw(
          "description ILIKE ? ESCAPE '\\'",
          [escapedQ]
        );
      });
    }
    if (params.createdFrom) {
      baseQuery.where('created_at', '>=', params.createdFrom.toISOString());
    }
    if (params.createdTo) {
      baseQuery.where('created_at', '<=', params.createdTo.toISOString());
    }

    const countQuery = baseQuery.clone().count('* as cnt').first();
    const dataQuery = baseQuery.clone().select('*');

    if (params.sort === 'newest') {
      dataQuery.orderBy('created_at', 'desc');
    } else if (params.sort === 'name') {
      dataQuery.orderByRaw('LOWER(name) ASC').orderBy('created_at', 'desc');
    } else {
      dataQuery.orderBy('members_count', 'desc').orderBy('created_at', 'desc');
    }

    dataQuery.limit(params.limit).offset(params.offset);

    const [countRow, rows] = await Promise.all([countQuery, dataQuery]);
    const total = Number((countRow as { cnt?: string | number } | undefined)?.cnt ?? 0);
    return { rows: rows as Array<Record<string, unknown>>, total };
  },

  async getFilters(): Promise<{
    countries: Array<{ code: string; count: number }>;
    categories: Array<{ name: string; count: number }>;
  }> {
    const [countryRes, categoryRes] = await Promise.all([
      db.raw(
        `
        SELECT TRIM(UPPER(country_code)) AS code, COUNT(*)::int AS count
        FROM communities
        WHERE country_code IS NOT NULL AND TRIM(country_code) <> ''
        GROUP BY TRIM(UPPER(country_code))
        ORDER BY count DESC, code ASC
        `
      ),
      db.raw(
        `
        SELECT category AS name, COUNT(*)::int AS count
        FROM communities
        WHERE category IS NOT NULL AND TRIM(category) <> ''
        GROUP BY category
        ORDER BY count DESC, name ASC
        `
      ),
    ]);

    return {
      countries: (countryRes.rows || []).map((r: { code: string; count: number }) => ({
        code: String(r.code),
        count: Number(r.count),
      })),
      categories: (categoryRes.rows || []).map((r: { name: string; count: number }) => ({
        name: String(r.name),
        count: Number(r.count),
      })),
    };
  },

  findById(id: string) {
    return db('communities').where({ id }).first();
  },

  findMember(communityId: string, userId: string) {
    return db('community_members').where({ community_id: communityId, user_id: userId }).first();
  },

  async upsertJoinRequest(communityId: string, userId: string) {
    const [request] = await db('community_join_requests')
      .insert({ community_id: communityId, user_id: userId, status: 'pending' })
      .onConflict(['community_id', 'user_id'])
      .merge({ status: 'pending', updated_at: db.fn.now() })
      .returning('*');
    return request;
  },

  cancelPendingJoinRequest(communityId: string, userId: string) {
    return db('community_join_requests')
      .where({ community_id: communityId, user_id: userId, status: 'pending' })
      .del();
  },

  findJoinRequest(reqId: string, communityId: string) {
    return db('community_join_requests').where({ id: reqId, community_id: communityId }).first();
  },

  updateJoinRequestStatus(reqId: string, status: 'approved' | 'rejected') {
    return db('community_join_requests').where({ id: reqId }).update({ status, updated_at: db.fn.now() });
  },

  hydrateCards(rows: Array<Record<string, unknown>>, viewerId?: string) {
    return hydrateCommunityCards(rows, viewerId);
  },

  async join(communityId: string, userId: string): Promise<number> {
    return db.transaction(async (trx) => {
      // Serialize concurrent join/leave mutations on the same community row
      await trx('communities').where({ id: communityId }).forUpdate().first();

      await trx('community_members')
        .insert({ community_id: communityId, user_id: userId, role: 'member' })
        .onConflict(['community_id', 'user_id'])
        .ignore();

      // Joining automatically approves any pending join request for this user
      await trx('community_join_requests')
        .where({ community_id: communityId, user_id: userId, status: 'pending' })
        .update({ status: 'approved', updated_at: trx.fn.now() });

      const countRow = await trx('community_members').where({ community_id: communityId }).count('* as cnt').first();
      const exactCount = Number((countRow as { cnt?: string | number } | undefined)?.cnt ?? 0);
      await trx('communities').where({ id: communityId }).update({ members_count: exactCount, updated_at: trx.fn.now() });
      return exactCount;
    });
  },

  async leave(communityId: string, userId: string): Promise<number> {
    return db.transaction(async (trx) => {
      await trx('communities').where({ id: communityId }).forUpdate().first();

      await trx('community_members')
        .where({ community_id: communityId, user_id: userId })
        .andWhereNot({ role: 'owner' })
        .del();

      const countRow = await trx('community_members').where({ community_id: communityId }).count('* as cnt').first();
      const exactCount = Number((countRow as { cnt?: string | number } | undefined)?.cnt ?? 0);
      await trx('communities').where({ id: communityId }).update({ members_count: exactCount, updated_at: trx.fn.now() });
      return exactCount;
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
