import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { assertUuid, HttpError } from '@infliq/shared';
import { AUTH_SERVICE_URL, db } from '../config';
import { AuditLogModel } from '../models/auditLog';
import { internalFetch } from '../services/internalClient';

const OPS = `${AUTH_SERVICE_URL}/internal/admin-ops`;

function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

function escapeHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatConfig(r: Record<string, unknown> | undefined) {
  const c = r || {};
  return {
    maintenanceMode: Boolean(c.maintenance_mode),
    maintenanceMessage: c.maintenance_message || '',
    android: { minVersion: c.android_min_version || '1.0.0', latestVersion: c.android_latest_version || '1.0.0', storeUrl: c.play_store_url || '' },
    ios: { minVersion: c.ios_min_version || '1.0.0', latestVersion: c.ios_latest_version || '1.0.0', storeUrl: c.app_store_url || '' },
    updatedAt: c.updated_at || null,
  };
}

function formatBanner(r: Record<string, unknown>) {
  return {
    id: r.id,
    title: r.title,
    message: r.message,
    ctaLabel: r.cta_label,
    ctaUrl: r.cta_url,
    platform: r.platform,
    severity: r.severity,
    isDismissible: Boolean(r.is_dismissible),
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    isActive: Boolean(r.is_active),
    createdAt: r.created_at,
  };
}

const configSchema = z.object({
  maintenanceMode: z.boolean().optional(),
  maintenanceMessage: z.string().trim().min(3).max(500).optional(),
  androidMinVersion: z.string().regex(/^\d+(\.\d+){0,3}$/).optional(),
  androidLatestVersion: z.string().regex(/^\d+(\.\d+){0,3}$/).optional(),
  iosMinVersion: z.string().regex(/^\d+(\.\d+){0,3}$/).optional(),
  iosLatestVersion: z.string().regex(/^\d+(\.\d+){0,3}$/).optional(),
  playStoreUrl: z.string().url().max(255).or(z.literal('')).optional(),
  appStoreUrl: z.string().url().max(255).or(z.literal('')).optional(),
});

const bannerSchema = z.object({
  title: z.string().trim().min(2).max(160),
  message: z.string().trim().max(500).default(''),
  ctaLabel: z.string().trim().max(60).default(''),
  ctaUrl: z.string().trim().max(255).default(''),
  platform: z.enum(['all', 'web', 'mobile']).default('all'),
  severity: z.enum(['info', 'success', 'warning', 'critical']).default('info'),
  isDismissible: z.boolean().default(true),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  isActive: z.boolean().default(true),
});

const PAGE_CSS = `
  body{margin:0;background:#f8fafc;color:#0f172a;font-family:Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;line-height:1.65}
  header{background:#fff;border-bottom:1px solid #e2e8f0;padding:16px 24px}
  .brand{max-width:820px;margin:0 auto;font-weight:700;font-size:18px;color:#5b21b6}
  main{max-width:820px;margin:28px auto;padding:0 24px 60px}
  .card{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:28px}
  h1{font-size:28px;margin:0 0 4px} h2{font-size:17px;margin:22px 0 6px}
  .meta{color:#64748b;font-size:13px;margin-bottom:20px}
  .body{white-space:pre-wrap;font-size:15px}
  a{color:#5b21b6} ul{padding-left:0;list-style:none} li{padding:12px 0;border-bottom:1px solid #f1f5f9}
  li small{display:block;color:#64748b}
`;

function htmlPage(title: string, inner: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} | INFLIQ</title><style>${PAGE_CSS}</style></head><body><header><div class="brand">INFLIQ</div></header><main>${inner}</main></body></html>`;
}

export const opsController = {
  // ===== APP CONFIG (maintenance + force update) =====
  async getConfigAdmin(_req: Request, res: Response, next: NextFunction) {
    try {
      const row = await db('app_config').where({ key: 'default' }).first();
      res.json({ success: true, config: formatConfig(row) });
    } catch (err) {
      next(err);
    }
  },

  async updateConfig(req: Request, res: Response, next: NextFunction) {
    try {
      const p = configSchema.parse(req.body);
      const fields: Record<string, unknown> = { updated_at: db.fn.now() };
      if (p.maintenanceMode !== undefined) fields.maintenance_mode = p.maintenanceMode;
      if (p.maintenanceMessage !== undefined) fields.maintenance_message = p.maintenanceMessage;
      if (p.androidMinVersion !== undefined) fields.android_min_version = p.androidMinVersion;
      if (p.androidLatestVersion !== undefined) fields.android_latest_version = p.androidLatestVersion;
      if (p.iosMinVersion !== undefined) fields.ios_min_version = p.iosMinVersion;
      if (p.iosLatestVersion !== undefined) fields.ios_latest_version = p.iosLatestVersion;
      if (p.playStoreUrl !== undefined) fields.play_store_url = p.playStoreUrl;
      if (p.appStoreUrl !== undefined) fields.app_store_url = p.appStoreUrl;
      const [updated] = await db('app_config').where({ key: 'default' }).update(fields).returning('*');
      await AuditLogModel.record(req.user!.sub, 'app_config.update', 'app_config', 'default', p);
      res.json({ success: true, config: formatConfig(updated) });
    } catch (err) {
      next(err);
    }
  },

  async getConfigPublic(req: Request, res: Response, next: NextFunction) {
    try {
      const row = await db('app_config').where({ key: 'default' }).first();
      const config = formatConfig(row);
      const platform = String(req.query.platform || '').toLowerCase();
      const version = String(req.query.version || '').trim();
      let updateRequired = false;
      let updateAvailable = false;
      if ((platform === 'android' || platform === 'ios') && /^\d+(\.\d+){0,3}$/.test(version)) {
        const side = config[platform];
        updateRequired = compareVersions(version, String(side.minVersion)) < 0;
        updateAvailable = compareVersions(version, String(side.latestVersion)) < 0;
      }
      res.json({ success: true, ...config, updateRequired, updateAvailable });
    } catch (err) {
      next(err);
    }
  },

  // ===== BANNERS =====
  async listBannersAdmin(_req: Request, res: Response, next: NextFunction) {
    try {
      const rows = (await db('app_banners').orderBy('created_at', 'desc')) as Array<Record<string, unknown>>;
      res.json({ success: true, count: rows.length, banners: rows.map(formatBanner) });
    } catch (err) {
      next(err);
    }
  },

  async createBanner(req: Request, res: Response, next: NextFunction) {
    try {
      const raw = req.body || {};
      const normalized = {
        ...raw,
        message: raw.message ?? raw.subtitle ?? '',
        ctaUrl: raw.ctaUrl ?? raw.actionUrl ?? '',
        isActive: raw.isActive !== undefined ? raw.isActive : raw.active !== undefined ? raw.active : true,
        platform:
          raw.platform ??
          (raw.placement === 'web' || raw.placement === 'mobile' || raw.placement === 'all' ? raw.placement : 'all'),
      };
      const b = bannerSchema.parse(normalized);
      const [created] = await db('app_banners')
        .insert({
          title: b.title,
          message: b.message,
          cta_label: b.ctaLabel,
          cta_url: b.ctaUrl,
          platform: b.platform,
          severity: b.severity,
          is_dismissible: b.isDismissible,
          ...(b.startsAt ? { starts_at: b.startsAt } : {}),
          ends_at: b.endsAt ?? null,
          is_active: b.isActive,
        })
        .returning('*');
      await AuditLogModel.record(req.user!.sub, 'banner.create', 'banner', String(created.id), { title: b.title });
      res.status(201).json({ success: true, banner: formatBanner(created) });
    } catch (err) {
      next(err);
    }
  },

  async updateBanner(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'bannerId');
      const raw = req.body || {};
      const normalized = {
        ...raw,
        ...(raw.message === undefined && raw.subtitle !== undefined ? { message: raw.subtitle } : {}),
        ...(raw.ctaUrl === undefined && raw.actionUrl !== undefined ? { ctaUrl: raw.actionUrl } : {}),
        ...(raw.isActive === undefined && raw.active !== undefined ? { isActive: raw.active } : {}),
        ...(raw.platform === undefined && (raw.placement === 'web' || raw.placement === 'mobile' || raw.placement === 'all')
          ? { platform: raw.placement }
          : {}),
      };
      const b = bannerSchema.partial().parse(normalized);
      const fields: Record<string, unknown> = { updated_at: db.fn.now() };
      if (b.title !== undefined) fields.title = b.title;
      if (b.message !== undefined) fields.message = b.message;
      if (b.ctaLabel !== undefined) fields.cta_label = b.ctaLabel;
      if (b.ctaUrl !== undefined) fields.cta_url = b.ctaUrl;
      if (b.platform !== undefined) fields.platform = b.platform;
      if (b.severity !== undefined) fields.severity = b.severity;
      if (b.isDismissible !== undefined) fields.is_dismissible = b.isDismissible;
      if (b.startsAt !== undefined) fields.starts_at = b.startsAt;
      if (b.endsAt !== undefined) fields.ends_at = b.endsAt;
      if (b.isActive !== undefined) fields.is_active = b.isActive;
      const [updated] = await db('app_banners').where({ id }).update(fields).returning('*');
      if (!updated) throw new HttpError(404, 'Banner not found', 'NOT_FOUND');
      await AuditLogModel.record(req.user!.sub, 'banner.update', 'banner', id);
      res.json({ success: true, banner: formatBanner(updated) });
    } catch (err) {
      next(err);
    }
  },

  async deleteBanner(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'bannerId');
      const deleted = await db('app_banners').where({ id }).del();
      if (!deleted) throw new HttpError(404, 'Banner not found', 'NOT_FOUND');
      await AuditLogModel.record(req.user!.sub, 'banner.delete', 'banner', id);
      res.json({ success: true, deleted: true, id });
    } catch (err) {
      next(err);
    }
  },

  async listBannersPublic(req: Request, res: Response, next: NextFunction) {
    try {
      const platform = String(req.query.platform || 'all').toLowerCase();
      const query = db('app_banners')
        .where({ is_active: true })
        .andWhere('starts_at', '<=', db.fn.now())
        .andWhere((qb) => qb.whereNull('ends_at').orWhere('ends_at', '>', db.fn.now()));
      if (platform === 'web' || platform === 'mobile') {
        query.andWhere((qb) => qb.where('platform', 'all').orWhere('platform', platform));
      }
      const rows = (await query.orderBy('created_at', 'desc')) as Array<Record<string, unknown>>;
      res.json({ success: true, count: rows.length, banners: rows.map(formatBanner) });
    } catch (err) {
      next(err);
    }
  },

  // ===== SUPPORT TICKETS / DELETION / EXPORT QUEUES (proxied to auth-user-service) =====
  async listTickets(req: Request, res: Response, next: NextFunction) {
    try {
      const qs = new URLSearchParams(req.query as Record<string, string>).toString();
      res.json(await internalFetch(`${OPS}/tickets?${qs}`));
    } catch (err) {
      next(err);
    }
  },

  async updateTicket(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'ticketId');
      const result = await internalFetch(`${OPS}/tickets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...req.body, adminName: req.user!.username }),
      });
      await AuditLogModel.record(req.user!.sub, 'support_ticket.update', 'support_ticket', id, { status: req.body?.status });
      res.json(result);
    } catch (err) {
      next(err);
    }
  },

  async listDeletionRequests(req: Request, res: Response, next: NextFunction) {
    try {
      const qs = new URLSearchParams(req.query as Record<string, string>).toString();
      res.json(await internalFetch(`${OPS}/deletion-requests?${qs}`));
    } catch (err) {
      next(err);
    }
  },

  async processDeletionRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'requestId');
      const result = await internalFetch(`${OPS}/deletion-requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...req.body, adminName: req.user!.username }),
      });
      await AuditLogModel.record(req.user!.sub, `account_deletion.${String(req.body?.action || 'process')}`, 'deletion_request', id);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },

  async listExportRequests(req: Request, res: Response, next: NextFunction) {
    try {
      const qs = new URLSearchParams(req.query as Record<string, string>).toString();
      res.json(await internalFetch(`${OPS}/data-exports?${qs}`));
    } catch (err) {
      next(err);
    }
  },

  async updateExportRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'requestId');
      const result = await internalFetch(`${OPS}/data-exports/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(req.body),
      });
      await AuditLogModel.record(req.user!.sub, 'data_export.update', 'data_export', id, { status: req.body?.status });
      res.json(result);
    } catch (err) {
      next(err);
    }
  },

  // ===== PUBLIC LEGAL WEB PAGES (Play Store / App Store URLs) =====
  async legalIndexPage(_req: Request, res: Response, next: NextFunction) {
    try {
      const rows = (await db('legal_policies').where({ is_published: true }).orderBy('sort_order', 'asc')) as Array<Record<string, unknown>>;
      const items = rows
        .map((r) => `<li><a href="/legal/${escapeHtml(r.slug)}"><strong>${escapeHtml(r.title)}</strong></a><small>${escapeHtml(r.subtitle)}</small></li>`)
        .join('');
      const inner = `<div class="card"><h1>INFLIQ Legal</h1><div class="meta">Policies and terms that apply to INFLIQ</div><ul>${items}<li><a href="/delete-account"><strong>Delete your account</strong></a><small>How to request deletion of your account and data</small></li></ul></div>`;
      res.type('html').send(htmlPage('Legal', inner));
    } catch (err) {
      next(err);
    }
  },

  async legalPolicyPage(req: Request, res: Response, next: NextFunction) {
    try {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      const row = await db('legal_policies').where({ slug, is_published: true }).first();
      if (!row) {
        res.status(404).type('html').send(htmlPage('Not found', '<div class="card"><h1>Page not found</h1><p><a href="/legal">Back to legal</a></p></div>'));
        return;
      }
      const eff = row.effective_date ? new Date(row.effective_date).toISOString().slice(0, 10) : '';
      const inner = `<div class="card"><h1>${escapeHtml(row.title)}</h1><div class="meta">Version ${escapeHtml(row.version)}${eff ? ` &middot; Effective ${escapeHtml(eff)}` : ''}</div><div class="body">${escapeHtml(row.content)}</div><p class="meta" style="margin-top:24px"><a href="/legal">All policies</a></p></div>`;
      res.type('html').send(htmlPage(String(row.title), inner));
    } catch (err) {
      next(err);
    }
  },

  async deleteAccountPage(_req: Request, res: Response, next: NextFunction) {
    try {
      const row = await db('legal_policies').where({ slug: 'account-deletion-policy', is_published: true }).first();
      const inner = `<div class="card"><h1>Delete your INFLIQ account</h1><div class="meta">Request deletion of your account and associated data</div>
        <h2>Option 1: In the app or website</h2><div class="body">Open Settings &gt; Tools &gt; Account management &gt; Delete account and confirm with your password or OTP.</div>
        <h2>Option 2: Without the app</h2><div class="body">Email <a href="mailto:support@infliq.app?subject=Account%20deletion%20request">support@infliq.app</a> from the email address or phone number registered on your account with the subject "Account deletion request". We will verify ownership and schedule deletion.</div>
        <h2>What happens to your data</h2><div class="body">${escapeHtml(row ? row.content : 'Your account is scheduled for deletion with a 30-day grace period, after which your profile, posts, stories and personal details are permanently deleted or anonymised.')}</div>
        <p class="meta" style="margin-top:24px"><a href="/legal">All policies</a></p></div>`;
      res.type('html').send(htmlPage('Delete account', inner));
    } catch (err) {
      next(err);
    }
  },
};
