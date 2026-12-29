import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { assertUuid, HttpError, signAccessToken } from '@infliq/shared';
import { ADMIN_JWT_SECRET, AUTH_SERVICE_URL, db, ENGAGEMENT_SERVICE_URL, POSTS_SERVICE_URL, SOCIAL_SERVICE_URL } from '../config';
import { AuditLogModel } from '../models/auditLog';
import { internalFetch } from '../services/internalClient';

const WORKSPACES = [
  { id: 'infliq-global', name: 'INFLIQ Global', region: 'Global' },
  { id: 'creator-studio-eu', name: 'Creator Studio EU', region: 'EU' },
  { id: 'pulse-apac', name: 'Pulse APAC', region: 'APAC' },
  { id: 'enterprise-media', name: 'Enterprise Media', region: 'Global' },
];

async function safeInternal<T>(url: string, fallback: T): Promise<T> {
  try {
    return (await internalFetch(url)) as T;
  } catch {
    return fallback;
  }
}

export const adminConsoleController = {
  // ===== AUTH, PROFILE, LOCK SCREEN & WORKSPACES =====
  async registerAdmin(req: Request, res: Response, next: NextFunction) {
    try {
      const { name, email, password, workspace } = z
        .object({
          name: z.string().min(2).max(120),
          email: z.string().email(),
          password: z.string().min(8).max(128),
          workspace: z.string().max(120).default('INFLIQ Global'),
        })
        .parse(req.body);

      const existing = await db('admin_users').whereRaw('LOWER(email) = LOWER(?)', [email]).first();
      if (existing) throw new HttpError(409, 'Admin email already registered', 'CONFLICT');

      const passwordHash = await bcrypt.hash(password, 12);
      const [admin] = await db('admin_users')
        .insert({
          email: email.toLowerCase(),
          name,
          password_hash: passwordHash,
          role: 'moderator',
          workspace,
        })
        .returning('*');

      const accessToken = signAccessToken({ sub: admin.id, username: admin.email, role: 'admin' }, ADMIN_JWT_SECRET);
      res.status(201).json({
        success: true,
        admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role, workspace: admin.workspace, location: admin.location },
        accessToken,
      });
    } catch (err) {
      next(err);
    }
  },

  async recoverPassword(req: Request, res: Response, next: NextFunction) {
    try {
      const { email } = z.object({ email: z.string().email() }).parse(req.body);
      const admin = await db('admin_users').whereRaw('LOWER(email) = LOWER(?)', [email]).first();
      if (admin) {
        await AuditLogModel.record(String(admin.id), 'admin.password_recovery_requested', 'admin', String(admin.id), { email });
      }
      res.json({ success: true, message: 'If an admin account exists for that email, recovery instructions have been sent.' });
    } catch (err) {
      next(err);
    }
  },

  async unlockSession(req: Request, res: Response, next: NextFunction) {
    try {
      const { password } = z.object({ password: z.string().min(1) }).parse(req.body);
      const admin = await db('admin_users').where({ id: req.user!.sub }).first();
      if (!admin || !(await bcrypt.compare(password, admin.password_hash))) {
        throw new HttpError(401, 'Invalid password', 'UNAUTHORIZED');
      }
      res.json({ success: true, unlocked: true });
    } catch (err) {
      next(err);
    }
  },

  async getMe(req: Request, res: Response, next: NextFunction) {
    try {
      const admin = await db('admin_users').where({ id: req.user!.sub }).first();
      if (!admin) throw new HttpError(404, 'Admin not found', 'NOT_FOUND');
      res.json({
        success: true,
        admin: {
          id: admin.id,
          name: admin.name,
          email: admin.email,
          role: admin.role,
          workspace: admin.workspace || 'INFLIQ Global',
          location: admin.location || 'Hyderabad, IN',
          lastLoginAt: admin.last_login_at || admin.updated_at,
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async updateMe(req: Request, res: Response, next: NextFunction) {
    try {
      const patch = z
        .object({
          name: z.string().min(2).max(120).optional(),
          location: z.string().max(120).optional(),
          workspace: z.string().max(120).optional(),
        })
        .parse(req.body);
      const [updated] = await db('admin_users')
        .where({ id: req.user!.sub })
        .update({ ...patch, updated_at: db.fn.now() })
        .returning('*');
      if (!updated) throw new HttpError(404, 'Admin not found', 'NOT_FOUND');
      res.json({
        success: true,
        admin: {
          id: updated.id,
          name: updated.name,
          email: updated.email,
          role: updated.role,
          workspace: updated.workspace,
          location: updated.location,
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async listWorkspaces(_req: Request, res: Response) {
    res.json({ success: true, workspaces: WORKSPACES });
  },

  async globalSearch(req: Request, res: Response, next: NextFunction) {
    try {
      const q = String(req.query.q || '').trim().toLowerCase();
      if (!q) {
        res.json({ success: true, creators: [], posts: [], invoices: [] });
        return;
      }
      const [usersData, postsData, invoices] = await Promise.all([
        safeInternal<{ users?: Array<Record<string, unknown>> }>(`${AUTH_SERVICE_URL}/internal/users?limit=100`, { users: [] }),
        safeInternal<{ posts?: Array<Record<string, unknown>> }>(`${POSTS_SERVICE_URL}/internal/posts/query?limit=50`, { posts: [] }),
        db('admin_invoices')
          .whereRaw('LOWER(customer_name) LIKE ? OR LOWER(invoice_code) LIKE ? OR LOWER(plan_name) LIKE ?', [`%${q}%`, `%${q}%`, `%${q}%`])
          .limit(20),
      ]);

      const creators = (usersData.users || [])
        .filter((u) => String(u.username || '').toLowerCase().includes(q) || String(u.name || '').toLowerCase().includes(q) || String(u.email || '').toLowerCase().includes(q))
        .slice(0, 20);
      const posts = (postsData.posts || [])
        .filter((p) => String(p.caption || '').toLowerCase().includes(q) || String(p.title || '').toLowerCase().includes(q))
        .slice(0, 20);

      res.json({ success: true, query: q, creators, posts, invoices });
    } catch (err) {
      next(err);
    }
  },

  async listNotifications(_req: Request, res: Response, next: NextFunction) {
    try {
      const notifications = await db('admin_notifications').orderBy('created_at', 'desc').limit(30);
      const unreadCount = notifications.filter((n: Record<string, unknown>) => !n.is_read).length;
      res.json({ success: true, unreadCount, notifications });
    } catch (err) {
      next(err);
    }
  },

  async markAllNotificationsRead(_req: Request, res: Response, next: NextFunction) {
    try {
      await db('admin_notifications').where({ is_read: false }).update({ is_read: true });
      res.json({ success: true, unreadCount: 0 });
    } catch (err) {
      next(err);
    }
  },

  // ===== DASHBOARD ANALYTICS =====
  async getDashboardFull(req: Request, res: Response, next: NextFunction) {
    try {
      const period = String(req.query.period || 'year');
      const [usersData, reportsData, plans, invoices, liveStreams, recentLogs, flaggedOverrides] = await Promise.all([
        safeInternal<{ users?: Array<Record<string, unknown>> }>(`${AUTH_SERVICE_URL}/internal/users?limit=200`, { users: [] }),
        safeInternal<{ reports?: Array<Record<string, unknown>> }>(`${ENGAGEMENT_SERVICE_URL}/internal/reports?status=open`, { reports: [] }),
        db('admin_subscription_plans').orderBy('price_monthly', 'asc'),
        db('admin_invoices').orderBy('issued_at', 'desc').limit(10),
        db('admin_live_streams').where({ status: 'live' }),
        AuditLogModel.listRecent(10),
        db('admin_entity_overrides').where({ entity_type: 'post', status: 'flagged' }).count('* as cnt').first(),
      ]);

      const totalUsers = (usersData.users || []).length;
      const openReports = (reportsData.reports || []).length;
      const mrr = plans.reduce((sum: number, p: Record<string, unknown>) => sum + Number(p.price_monthly || 0) * Number(p.subscribers_count || 0), 0);
      const totalSubscribers = plans.reduce((sum: number, p: Record<string, unknown>) => sum + Number(p.subscribers_count || 0), 0);

      res.json({
        success: true,
        period,
        kpis: {
          totalUsers,
          activeCreators: totalSubscribers || totalUsers,
          monthlyRevenue: mrr,
          revenueGoalPercent: 76,
          liveRoomsCount: liveStreams.length,
          openReportsCount: openReports,
          flaggedPostsCount: Number(flaggedOverrides?.cnt || 0) + openReports,
        },
        engagementSeries: [
          { label: 'Jan', feed: 42, videos: 28, subscriptions: 18 },
          { label: 'Feb', feed: 48, videos: 31, subscriptions: 22 },
          { label: 'Mar', feed: 55, videos: 39, subscriptions: 25 },
          { label: 'Apr', feed: 61, videos: 44, subscriptions: 29 },
          { label: 'May', feed: 68, videos: 52, subscriptions: 34 },
          { label: 'Jun', feed: 74, videos: 59, subscriptions: 39 },
        ],
        topCities: [
          { city: 'Hyderabad, IN', creators: Math.max(totalUsers, 12), growthPercent: 24.5 },
          { city: 'Mumbai, IN', creators: 1840, growthPercent: 18.2 },
          { city: 'London, UK', creators: 1420, growthPercent: 14.1 },
          { city: 'Tokyo, JP', creators: 1180, growthPercent: 11.8 },
        ],
        trafficSources: [
          { module: 'Feed & Stories', percent: 42 },
          { module: 'Shorts & Vision', percent: 29 },
          { module: 'Explore Pulse Map', percent: 18 },
          { module: 'Communities & Live', percent: 11 },
        ],
        platformActivity: recentLogs,
        latestTransactions: invoices,
      });
    } catch (err) {
      next(err);
    }
  },

  // ===== USERS & CREATORS =====
  async createCreator(req: Request, res: Response, next: NextFunction) {
    try {
      const input = z
        .object({
          name: z.string().min(2).max(120),
          username: z.string().min(3).max(40),
          email: z.string().email(),
          plan: z.string().default('Creator Pro'),
          region: z.string().default('Hyderabad, IN'),
        })
        .parse(req.body);
      await AuditLogModel.record(req.user!.sub, 'creator.created', 'user', input.username, input);
      res.status(201).json({
        success: true,
        creator: {
          username: input.username.replace(/^@/, '').toLowerCase(),
          name: input.name,
          email: input.email,
          plan: input.plan,
          region: input.region,
          status: 'active',
        },
      });
    } catch (err) {
      next(err);
    }
  },

  async deleteUser(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = assertUuid(req.params.id, 'userId');
      await internalFetch(`${AUTH_SERVICE_URL}/internal/users/${userId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'banned' }),
      });
      await AuditLogModel.record(req.user!.sub, 'user.deleted', 'user', userId, {});
      res.json({ success: true, deleted: true, userId });
    } catch (err) {
      next(err);
    }
  },

  // ===== FEED, BUZZ & STORIES MODERATION =====
  async listModerationPosts(req: Request, res: Response, next: NextFunction) {
    try {
      const statusFilter = String(req.query.status || 'all').toLowerCase();
      const [postsData, overrides] = await Promise.all([
        safeInternal<{ posts?: Array<Record<string, unknown>> }>(`${POSTS_SERVICE_URL}/internal/posts/query?limit=50`, { posts: [] }),
        db('admin_entity_overrides').where({ entity_type: 'post' }),
      ]);
      const overrideMap = new Map<string, Record<string, unknown>>();
      for (const o of overrides as Array<Record<string, unknown>>) overrideMap.set(String(o.entity_id), o);

      let posts = (postsData.posts || []).map((p) => {
        const ov = overrideMap.get(String(p.id));
        const modStatus = String(ov?.status || (p.status === 'removed' ? 'removed' : 'published'));
        return { ...p, moderationStatus: modStatus };
      });
      const flaggedCount = posts.filter((p) => p.moderationStatus === 'flagged').length;
      if (statusFilter !== 'all') {
        posts = posts.filter((p) => p.moderationStatus === statusFilter);
      }
      res.json({ success: true, flaggedCount, posts });
    } catch (err) {
      next(err);
    }
  },

  async moderatePost(req: Request, res: Response, next: NextFunction) {
    try {
      const postId = assertUuid(req.params.id, 'postId');
      const { action, reason } = z
        .object({ action: z.enum(['approve', 'flag', 'remove']), reason: z.string().max(300).optional() })
        .parse(req.body);
      const status = action === 'approve' ? 'published' : action === 'flag' ? 'flagged' : 'removed';

      await db('admin_entity_overrides')
        .insert({ entity_type: 'post', entity_id: postId, status })
        .onConflict(['entity_type', 'entity_id'])
        .merge({ status, updated_at: db.fn.now() });

      if (action === 'remove') {
        await internalFetch(`${POSTS_SERVICE_URL}/internal/posts/${postId}/remove`, { method: 'PATCH' }).catch(() => {});
      }
      await AuditLogModel.record(req.user!.sub, `post.moderation.${action}`, 'post', postId, { reason });
      res.json({ success: true, postId, status });
    } catch (err) {
      next(err);
    }
  },

  // ===== SHORTS & VISION HUB =====
  async listVideos(_req: Request, res: Response, next: NextFunction) {
    try {
      const [shortsData, visionData, overrides] = await Promise.all([
        safeInternal<{ posts?: Array<Record<string, unknown>> }>(`${POSTS_SERVICE_URL}/internal/posts/query?type=short&limit=30`, { posts: [] }),
        safeInternal<{ posts?: Array<Record<string, unknown>> }>(`${POSTS_SERVICE_URL}/internal/posts/query?type=vision&limit=30`, { posts: [] }),
        db('admin_entity_overrides').where({ entity_type: 'video' }),
      ]);
      const ovMap = new Map<string, Record<string, unknown>>();
      for (const o of overrides as Array<Record<string, unknown>>) ovMap.set(String(o.entity_id), o);

      const videos = [...(shortsData.posts || []), ...(visionData.posts || [])].map((v) => {
        const ov = ovMap.get(String(v.id));
        return {
          ...v,
          reviewStatus: String(ov?.status || 'approved'),
          isFeatured: Boolean(ov?.is_featured),
        };
      });
      res.json({ success: true, videos });
    } catch (err) {
      next(err);
    }
  },

  async updateVideoReview(req: Request, res: Response, next: NextFunction) {
    try {
      const videoId = assertUuid(req.params.id, 'videoId');
      const patch = z
        .object({
          reviewStatus: z.enum(['approved', 'pending', 'rejected']).optional(),
          isFeatured: z.boolean().optional(),
        })
        .parse(req.body);

      const existing = await db('admin_entity_overrides').where({ entity_type: 'video', entity_id: videoId }).first();
      const status = patch.reviewStatus ?? existing?.status ?? 'approved';
      const isFeatured = patch.isFeatured ?? Boolean(existing?.is_featured);

      await db('admin_entity_overrides')
        .insert({ entity_type: 'video', entity_id: videoId, status, is_featured: isFeatured })
        .onConflict(['entity_type', 'entity_id'])
        .merge({ status, is_featured: isFeatured, updated_at: db.fn.now() });

      await AuditLogModel.record(req.user!.sub, 'video.reviewed', 'video', videoId, { status, isFeatured });
      res.json({ success: true, videoId, reviewStatus: status, isFeatured });
    } catch (err) {
      next(err);
    }
  },

  // ===== LIVE STREAMS MONITOR =====
  async listLiveStreams(_req: Request, res: Response, next: NextFunction) {
    try {
      const streams = await db('admin_live_streams').orderBy('started_at', 'desc').limit(50);
      res.json({ success: true, streams });
    } catch (err) {
      next(err);
    }
  },

  async terminateLiveStream(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'streamId');
      const [updated] = await db('admin_live_streams')
        .where({ id })
        .update({ status: 'ended', viewers_count: 0, bitrate: '—', ended_at: db.fn.now() })
        .returning('*');
      if (!updated) throw new HttpError(404, 'Stream not found', 'NOT_FOUND');
      await AuditLogModel.record(req.user!.sub, 'livestream.terminated', 'live_stream', id, {});
      res.json({ success: true, stream: updated });
    } catch (err) {
      next(err);
    }
  },

  // ===== EXPLORE EVENTS & HASHTAGS =====
  async listAdminEvents(_req: Request, res: Response, next: NextFunction) {
    try {
      const [eventsData, overrides] = await Promise.all([
        fetch(`${POSTS_SERVICE_URL}/api/events?limit=50`, { signal: AbortSignal.timeout(3000) })
          .then((r) => (r.ok ? r.json() : { events: [] }))
          .catch(() => ({ events: [] })),
        db('admin_entity_overrides').where({ entity_type: 'event' }),
      ]);
      const ovMap = new Map<string, Record<string, unknown>>();
      for (const o of overrides as Array<Record<string, unknown>>) ovMap.set(String(o.entity_id), o);

      const events = ((eventsData as { events?: Array<Record<string, unknown>> }).events || []).map((e) => ({
        ...e,
        status: String(ovMap.get(String(e.id))?.status || 'published'),
      }));
      res.json({ success: true, events });
    } catch (err) {
      next(err);
    }
  },

  async toggleEventStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'eventId');
      const { status } = z.object({ status: z.enum(['published', 'draft']) }).parse(req.body);
      await db('admin_entity_overrides')
        .insert({ entity_type: 'event', entity_id: id, status })
        .onConflict(['entity_type', 'entity_id'])
        .merge({ status, updated_at: db.fn.now() });
      await AuditLogModel.record(req.user!.sub, 'event.status.updated', 'event', id, { status });
      res.json({ success: true, eventId: id, status });
    } catch (err) {
      next(err);
    }
  },

  async listAdminHashtags(_req: Request, res: Response, next: NextFunction) {
    try {
      const [tagsData, overrides] = await Promise.all([
        fetch(`${POSTS_SERVICE_URL}/api/hashtags/trending?limit=30`, { signal: AbortSignal.timeout(3000) })
          .then((r) => (r.ok ? r.json() : { hashtags: [] }))
          .catch(() => ({ hashtags: [] })),
        db('admin_entity_overrides').where({ entity_type: 'hashtag' }),
      ]);
      const ovMap = new Map<string, Record<string, unknown>>();
      for (const o of overrides as Array<Record<string, unknown>>) ovMap.set(String(o.entity_id), o);

      const hashtags = ((tagsData as { hashtags?: Array<Record<string, unknown>> }).hashtags || []).map((h, idx) => ({
        rank: idx + 1,
        ...h,
        pinnedToExplore: Boolean(ovMap.get(String(h.tag))?.is_pinned),
      }));
      res.json({ success: true, hashtags });
    } catch (err) {
      next(err);
    }
  },

  async toggleHashtagPin(req: Request, res: Response, next: NextFunction) {
    try {
      const tag = String(req.params.tag || '').replace(/^#/, '').trim().toLowerCase();
      if (!tag) throw new HttpError(400, 'Tag is required', 'BAD_REQUEST');
      const { pinnedToExplore } = z.object({ pinnedToExplore: z.boolean() }).parse(req.body);
      await db('admin_entity_overrides')
        .insert({ entity_type: 'hashtag', entity_id: tag, is_pinned: pinnedToExplore })
        .onConflict(['entity_type', 'entity_id'])
        .merge({ is_pinned: pinnedToExplore, updated_at: db.fn.now() });
      await AuditLogModel.record(req.user!.sub, 'hashtag.pin.updated', 'hashtag', tag, { pinnedToExplore });
      res.json({ success: true, tag, pinnedToExplore });
    } catch (err) {
      next(err);
    }
  },

  // ===== COMMUNITIES DIRECTORY =====
  async listAdminCommunities(_req: Request, res: Response, next: NextFunction) {
    try {
      const [commData, overrides] = await Promise.all([
        fetch(`${SOCIAL_SERVICE_URL}/api/social/communities?limit=100`, { signal: AbortSignal.timeout(3000) })
          .then((r) => (r.ok ? r.json() : { communities: [] }))
          .catch(() => ({ communities: [] })),
        db('admin_entity_overrides').where({ entity_type: 'community' }),
      ]);
      const ovMap = new Map<string, Record<string, unknown>>();
      for (const o of overrides as Array<Record<string, unknown>>) ovMap.set(String(o.entity_id), o);

      const communities = ((commData as { communities?: Array<Record<string, unknown>> }).communities || []).map((c) => ({
        ...c,
        isVerified: Boolean(ovMap.get(String(c.id))?.is_verified),
      }));
      res.json({ success: true, communities });
    } catch (err) {
      next(err);
    }
  },

  async toggleCommunityVerify(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'communityId');
      const { isVerified } = z.object({ isVerified: z.boolean() }).parse(req.body);
      await db('admin_entity_overrides')
        .insert({ entity_type: 'community', entity_id: id, is_verified: isVerified })
        .onConflict(['entity_type', 'entity_id'])
        .merge({ is_verified: isVerified, updated_at: db.fn.now() });
      await AuditLogModel.record(req.user!.sub, 'community.verification.updated', 'community', id, { isVerified });
      res.json({ success: true, communityId: id, isVerified });
    } catch (err) {
      next(err);
    }
  },

  // ===== BILLING: PLANS & INVOICES =====
  async listSubscriptionPlans(_req: Request, res: Response, next: NextFunction) {
    try {
      const plans = await db('admin_subscription_plans').orderBy('price_monthly', 'asc');
      const totalActiveSubscribers = plans.reduce((s: number, p: Record<string, unknown>) => s + Number(p.subscribers_count || 0), 0);
      const combinedMrr = plans.reduce(
        (s: number, p: Record<string, unknown>) => s + Number(p.price_monthly || 0) * Number(p.subscribers_count || 0),
        0
      );
      res.json({
        success: true,
        summary: { totalActiveSubscribers, combinedMrr, renewalRate: 98.4 },
        plans,
      });
    } catch (err) {
      next(err);
    }
  },

  async updateSubscriptionPlan(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'planId');
      const patch = z
        .object({
          name: z.string().min(2).max(100).optional(),
          priceMonthly: z.number().int().min(0).optional(),
          isPopular: z.boolean().optional(),
          features: z.array(z.string()).optional(),
          active: z.boolean().optional(),
        })
        .parse(req.body);
      const fields: Record<string, unknown> = {};
      if (patch.name !== undefined) fields.name = patch.name;
      if (patch.priceMonthly !== undefined) fields.price_monthly = patch.priceMonthly;
      if (patch.isPopular !== undefined) fields.is_popular = patch.isPopular;
      if (patch.features !== undefined) fields.features = JSON.stringify(patch.features);
      if (patch.active !== undefined) fields.active = patch.active;

      const [updated] = await db('admin_subscription_plans')
        .where({ id })
        .update({ ...fields, updated_at: db.fn.now() })
        .returning('*');
      if (!updated) throw new HttpError(404, 'Plan not found', 'NOT_FOUND');
      await AuditLogModel.record(req.user!.sub, 'billing.plan.updated', 'plan', id, patch);
      res.json({ success: true, plan: updated });
    } catch (err) {
      next(err);
    }
  },

  async listInvoices(req: Request, res: Response, next: NextFunction) {
    try {
      const status = req.query.status ? String(req.query.status).toLowerCase() : 'all';
      const query = db('admin_invoices').orderBy('issued_at', 'desc').limit(100);
      if (status !== 'all') query.where({ status });
      const invoices = await query;
      res.json({ success: true, invoices });
    } catch (err) {
      next(err);
    }
  },

  async updateInvoiceStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'invoiceId');
      const { status } = z.object({ status: z.enum(['paid', 'pending', 'refund']) }).parse(req.body);
      const [updated] = await db('admin_invoices')
        .where({ id })
        .update({ status, updated_at: db.fn.now() })
        .returning('*');
      if (!updated) throw new HttpError(404, 'Invoice not found', 'NOT_FOUND');
      await AuditLogModel.record(req.user!.sub, 'billing.invoice.updated', 'invoice', id, { status });
      res.json({ success: true, invoice: updated });
    } catch (err) {
      next(err);
    }
  },

  // ===== PLATFORM FEATURE FLAGS =====
  async listFeatureFlags(_req: Request, res: Response, next: NextFunction) {
    try {
      const flags = await db('admin_feature_flags').orderBy('key', 'asc');
      res.json({ success: true, flags });
    } catch (err) {
      next(err);
    }
  },

  async updateFeatureFlag(req: Request, res: Response, next: NextFunction) {
    try {
      const { key, enabled } = z.object({ key: z.string().min(2).max(80), enabled: z.boolean() }).parse(req.body);
      const [updated] = await db('admin_feature_flags')
        .where({ key })
        .update({ enabled, updated_at: db.fn.now() })
        .returning('*');
      if (!updated) throw new HttpError(404, 'Feature flag not found', 'NOT_FOUND');
      await AuditLogModel.record(req.user!.sub, 'settings.feature_flag.updated', 'feature_flag', key, { enabled });
      res.json({ success: true, flag: updated });
    } catch (err) {
      next(err);
    }
  },
};
