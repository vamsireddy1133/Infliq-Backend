import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { assertUuid, HttpError } from '@infliq/shared';
import { db } from '../config';
import { AuditLogModel } from '../models/auditLog';

const slugSchema = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .regex(/^[a-z0-9-]+$/, 'Slug must contain only lowercase letters, numbers, and hyphens');

const createPolicySchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(2).max(160),
  subtitle: z.string().trim().max(255).default(''),
  content: z.string().min(1),
  version: z.string().trim().max(32).default('1.0'),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sortOrder: z.number().int().min(0).max(9999).default(10),
  isPublished: z.boolean().default(true),
});

const updatePolicySchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  subtitle: z.string().trim().max(255).optional(),
  content: z.string().min(1).optional(),
  version: z.string().trim().max(32).optional(),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  isPublished: z.boolean().optional(),
});

const createFaqSchema = z.object({
  question: z.string().trim().min(3).max(255),
  category: z.string().trim().min(2).max(120).default('General'),
  answer: z.string().trim().min(3),
  sortOrder: z.number().int().min(0).max(9999).default(10),
  isPublished: z.boolean().default(true),
});

const updateFaqSchema = createFaqSchema.partial();

const createHelpTopicSchema = z.object({
  slug: slugSchema,
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(300).default(''),
  content: z.string().min(1),
  sortOrder: z.number().int().min(0).max(9999).default(10),
  isPublished: z.boolean().default(true),
});

const updateHelpTopicSchema = createHelpTopicSchema.omit({ slug: true }).partial();

const updateAboutSchema = z.object({
  headline: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().min(2).optional(),
  supportEmail: z.string().email().max(160).optional(),
  websiteUrl: z.string().url().max(255).optional(),
  webVersion: z.string().trim().max(32).optional(),
  mobileVersion: z.string().trim().max(32).optional(),
});

function formatPolicy(r: Record<string, unknown>) {
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    subtitle: r.subtitle || '',
    content: r.content || '',
    version: r.version || '1.0',
    effectiveDate: r.effective_date,
    sortOrder: Number(r.sort_order || 0),
    isPublished: Boolean(r.is_published),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function formatFaq(r: Record<string, unknown>) {
  return {
    id: r.id,
    question: r.question,
    category: r.category,
    answer: r.answer,
    sortOrder: Number(r.sort_order || 0),
    isPublished: Boolean(r.is_published),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function formatHelpTopic(r: Record<string, unknown>) {
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    description: r.description || '',
    content: r.content || '',
    sortOrder: Number(r.sort_order || 0),
    isPublished: Boolean(r.is_published),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function formatAbout(r: Record<string, unknown> | undefined) {
  if (!r) {
    return {
      headline: 'A place to connect and create.',
      description: 'Share what inspires you, discover new perspectives and connect with the communities that matter to you.',
      supportEmail: 'support@infliq.app',
      websiteUrl: 'https://infliq.in',
      webVersion: 'V.01',
      mobileVersion: '1.0.0',
      updatedAt: null,
    };
  }
  return {
    headline: r.headline,
    description: r.description,
    supportEmail: r.support_email,
    websiteUrl: r.website_url,
    webVersion: r.web_version,
    mobileVersion: r.mobile_version,
    updatedAt: r.updated_at,
  };
}

export const settingsContentController = {
  // ================= ADMIN CRUD: LEGAL & POLICY DOCUMENTS =================
  async listPoliciesAdmin(_req: Request, res: Response, next: NextFunction) {
    try {
      const rows = (await db('legal_policies').orderBy('sort_order', 'asc').orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;
      res.json({ success: true, count: rows.length, policies: rows.map(formatPolicy) });
    } catch (err) {
      next(err);
    }
  },

  async getPolicyAdmin(req: Request, res: Response, next: NextFunction) {
    try {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      const row = await db('legal_policies').where({ slug }).first();
      if (!row) throw new HttpError(404, 'Policy document not found', 'NOT_FOUND');
      res.json({ success: true, policy: formatPolicy(row) });
    } catch (err) {
      next(err);
    }
  },

  async createPolicy(req: Request, res: Response, next: NextFunction) {
    try {
      const input = createPolicySchema.parse(req.body);
      const exists = await db('legal_policies').where({ slug: input.slug }).first();
      if (exists) throw new HttpError(409, 'Policy with this slug already exists', 'CONFLICT');

      const [created] = await db('legal_policies')
        .insert({
          slug: input.slug,
          title: input.title,
          subtitle: input.subtitle,
          content: input.content,
          version: input.version,
          ...(input.effectiveDate ? { effective_date: input.effectiveDate } : {}),
          sort_order: input.sortOrder,
          is_published: input.isPublished,
          updated_by: req.user!.sub,
        })
        .returning('*');

      await AuditLogModel.record(req.user!.sub, 'legal_policy.create', 'legal_policy', String(created.slug), {
        title: created.title,
        version: created.version,
      });
      res.status(201).json({ success: true, policy: formatPolicy(created) });
    } catch (err) {
      next(err);
    }
  },

  async updatePolicy(req: Request, res: Response, next: NextFunction) {
    try {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      const patch = updatePolicySchema.parse(req.body);
      const fields: Record<string, unknown> = { updated_at: db.fn.now(), updated_by: req.user!.sub };
      if (patch.title !== undefined) fields.title = patch.title;
      if (patch.subtitle !== undefined) fields.subtitle = patch.subtitle;
      if (patch.content !== undefined) fields.content = patch.content;
      if (patch.version !== undefined) fields.version = patch.version;
      if (patch.effectiveDate !== undefined) fields.effective_date = patch.effectiveDate;
      if (patch.sortOrder !== undefined) fields.sort_order = patch.sortOrder;
      if (patch.isPublished !== undefined) fields.is_published = patch.isPublished;

      const [updated] = await db('legal_policies').where({ slug }).update(fields).returning('*');
      if (!updated) throw new HttpError(404, 'Policy document not found', 'NOT_FOUND');

      await AuditLogModel.record(req.user!.sub, 'legal_policy.update', 'legal_policy', slug, {
        version: updated.version,
        isPublished: updated.is_published,
      });
      res.json({ success: true, policy: formatPolicy(updated) });
    } catch (err) {
      next(err);
    }
  },

  async deletePolicy(req: Request, res: Response, next: NextFunction) {
    try {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      const deleted = await db('legal_policies').where({ slug }).del();
      if (!deleted) throw new HttpError(404, 'Policy document not found', 'NOT_FOUND');

      await AuditLogModel.record(req.user!.sub, 'legal_policy.delete', 'legal_policy', slug);
      res.json({ success: true, deleted: true, slug });
    } catch (err) {
      next(err);
    }
  },

  // ================= ADMIN CRUD: FAQ ITEMS =================
  async listFaqsAdmin(_req: Request, res: Response, next: NextFunction) {
    try {
      const rows = (await db('faq_items').orderBy('sort_order', 'asc').orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;
      res.json({ success: true, count: rows.length, faqs: rows.map(formatFaq) });
    } catch (err) {
      next(err);
    }
  },

  async createFaq(req: Request, res: Response, next: NextFunction) {
    try {
      const input = createFaqSchema.parse(req.body);
      const [created] = await db('faq_items')
        .insert({
          question: input.question,
          category: input.category,
          answer: input.answer,
          sort_order: input.sortOrder,
          is_published: input.isPublished,
        })
        .returning('*');

      await AuditLogModel.record(req.user!.sub, 'faq.create', 'faq', String(created.id), { question: created.question });
      res.status(201).json({ success: true, faq: formatFaq(created) });
    } catch (err) {
      next(err);
    }
  },

  async updateFaq(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'faqId');
      const patch = updateFaqSchema.parse(req.body);
      const fields: Record<string, unknown> = { updated_at: db.fn.now() };
      if (patch.question !== undefined) fields.question = patch.question;
      if (patch.category !== undefined) fields.category = patch.category;
      if (patch.answer !== undefined) fields.answer = patch.answer;
      if (patch.sortOrder !== undefined) fields.sort_order = patch.sortOrder;
      if (patch.isPublished !== undefined) fields.is_published = patch.isPublished;

      const [updated] = await db('faq_items').where({ id }).update(fields).returning('*');
      if (!updated) throw new HttpError(404, 'FAQ item not found', 'NOT_FOUND');

      await AuditLogModel.record(req.user!.sub, 'faq.update', 'faq', id, { question: updated.question });
      res.json({ success: true, faq: formatFaq(updated) });
    } catch (err) {
      next(err);
    }
  },

  async deleteFaq(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'faqId');
      const deleted = await db('faq_items').where({ id }).del();
      if (!deleted) throw new HttpError(404, 'FAQ item not found', 'NOT_FOUND');

      await AuditLogModel.record(req.user!.sub, 'faq.delete', 'faq', id);
      res.json({ success: true, deleted: true, id });
    } catch (err) {
      next(err);
    }
  },

  // ================= ADMIN CRUD: HELP CENTER TOPICS =================
  async listHelpTopicsAdmin(_req: Request, res: Response, next: NextFunction) {
    try {
      const rows = (await db('help_topics').orderBy('sort_order', 'asc').orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;
      res.json({ success: true, count: rows.length, topics: rows.map(formatHelpTopic) });
    } catch (err) {
      next(err);
    }
  },

  async createHelpTopic(req: Request, res: Response, next: NextFunction) {
    try {
      const input = createHelpTopicSchema.parse(req.body);
      const exists = await db('help_topics').where({ slug: input.slug }).first();
      if (exists) throw new HttpError(409, 'Help topic with this slug already exists', 'CONFLICT');

      const [created] = await db('help_topics')
        .insert({
          slug: input.slug,
          title: input.title,
          description: input.description,
          content: input.content,
          sort_order: input.sortOrder,
          is_published: input.isPublished,
        })
        .returning('*');

      await AuditLogModel.record(req.user!.sub, 'help_topic.create', 'help_topic', String(created.slug), { title: created.title });
      res.status(201).json({ success: true, topic: formatHelpTopic(created) });
    } catch (err) {
      next(err);
    }
  },

  async updateHelpTopic(req: Request, res: Response, next: NextFunction) {
    try {
      const idOrSlug = String(req.params.id || '').trim();
      const patch = updateHelpTopicSchema.parse(req.body);
      const fields: Record<string, unknown> = { updated_at: db.fn.now() };
      if (patch.title !== undefined) fields.title = patch.title;
      if (patch.description !== undefined) fields.description = patch.description;
      if (patch.content !== undefined) fields.content = patch.content;
      if (patch.sortOrder !== undefined) fields.sort_order = patch.sortOrder;
      if (patch.isPublished !== undefined) fields.is_published = patch.isPublished;

      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
      const [updated] = await db('help_topics')
        .where(isUuid ? { id: idOrSlug } : { slug: idOrSlug.toLowerCase() })
        .update(fields)
        .returning('*');
      if (!updated) throw new HttpError(404, 'Help topic not found', 'NOT_FOUND');

      await AuditLogModel.record(req.user!.sub, 'help_topic.update', 'help_topic', String(updated.slug));
      res.json({ success: true, topic: formatHelpTopic(updated) });
    } catch (err) {
      next(err);
    }
  },

  async deleteHelpTopic(req: Request, res: Response, next: NextFunction) {
    try {
      const idOrSlug = String(req.params.id || '').trim();
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
      const deleted = await db('help_topics')
        .where(isUuid ? { id: idOrSlug } : { slug: idOrSlug.toLowerCase() })
        .del();
      if (!deleted) throw new HttpError(404, 'Help topic not found', 'NOT_FOUND');

      await AuditLogModel.record(req.user!.sub, 'help_topic.delete', 'help_topic', idOrSlug);
      res.json({ success: true, deleted: true });
    } catch (err) {
      next(err);
    }
  },

  // ================= ADMIN CRUD: ABOUT INFLIQ =================
  async getAboutAdmin(_req: Request, res: Response, next: NextFunction) {
    try {
      const row = await db('app_about_settings').where({ key: 'default' }).first();
      res.json({ success: true, about: formatAbout(row) });
    } catch (err) {
      next(err);
    }
  },

  async updateAbout(req: Request, res: Response, next: NextFunction) {
    try {
      const patch = updateAboutSchema.parse(req.body);
      const fields: Record<string, unknown> = { updated_at: db.fn.now() };
      if (patch.headline !== undefined) fields.headline = patch.headline;
      if (patch.description !== undefined) fields.description = patch.description;
      if (patch.supportEmail !== undefined) fields.support_email = patch.supportEmail;
      if (patch.websiteUrl !== undefined) fields.website_url = patch.websiteUrl;
      if (patch.webVersion !== undefined) fields.web_version = patch.webVersion;
      if (patch.mobileVersion !== undefined) fields.mobile_version = patch.mobileVersion;

      const [updated] = await db('app_about_settings').where({ key: 'default' }).update(fields).returning('*');
      await AuditLogModel.record(req.user!.sub, 'about.update', 'app_about_settings', 'default', patch);
      res.json({ success: true, about: formatAbout(updated) });
    } catch (err) {
      next(err);
    }
  },

  // ================= PUBLIC VIEW APIs (MOBILE APP & WEB /settings) =================
  async getPublicSettingsBundle(_req: Request, res: Response, next: NextFunction) {
    try {
      const [aboutRow, policies, faqs, topics] = await Promise.all([
        db('app_about_settings').where({ key: 'default' }).first(),
        db('legal_policies').where({ is_published: true }).orderBy('sort_order', 'asc').orderBy('created_at', 'asc'),
        db('faq_items').where({ is_published: true }).orderBy('sort_order', 'asc').orderBy('created_at', 'asc'),
        db('help_topics').where({ is_published: true }).orderBy('sort_order', 'asc').orderBy('created_at', 'asc'),
      ]);

      res.json({
        success: true,
        about: formatAbout(aboutRow),
        policies: (policies as Array<Record<string, unknown>>).map(formatPolicy),
        faqs: (faqs as Array<Record<string, unknown>>).map(formatFaq),
        helpTopics: (topics as Array<Record<string, unknown>>).map(formatHelpTopic),
      });
    } catch (err) {
      next(err);
    }
  },

  async listPublicPolicies(_req: Request, res: Response, next: NextFunction) {
    try {
      const rows = (await db('legal_policies')
        .where({ is_published: true })
        .orderBy('sort_order', 'asc')
        .orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;
      res.json({ success: true, count: rows.length, policies: rows.map(formatPolicy) });
    } catch (err) {
      next(err);
    }
  },

  async getPublicPolicyBySlug(req: Request, res: Response, next: NextFunction) {
    try {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      const row = await db('legal_policies').where({ slug, is_published: true }).first();
      if (!row) throw new HttpError(404, 'Policy document not found', 'NOT_FOUND');
      res.json({ success: true, policy: formatPolicy(row) });
    } catch (err) {
      next(err);
    }
  },

  async listPublicFaqs(req: Request, res: Response, next: NextFunction) {
    try {
      const q = String(req.query.q || '').trim();
      const category = String(req.query.category || '').trim();
      const query = db('faq_items').where({ is_published: true });
      if (category) query.andWhereRaw('LOWER(category) = LOWER(?)', [category]);
      if (q) {
        const pattern = `%${q}%`;
        query.andWhere((qb) => {
          qb.whereRaw('LOWER(question) LIKE LOWER(?)', [pattern])
            .orWhereRaw('LOWER(answer) LIKE LOWER(?)', [pattern])
            .orWhereRaw('LOWER(category) LIKE LOWER(?)', [pattern]);
        });
      }
      const rows = (await query.orderBy('sort_order', 'asc').orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;
      res.json({ success: true, count: rows.length, faqs: rows.map(formatFaq) });
    } catch (err) {
      next(err);
    }
  },

  async listPublicHelpTopics(req: Request, res: Response, next: NextFunction) {
    try {
      const q = String(req.query.q || '').trim();
      const query = db('help_topics').where({ is_published: true });
      if (q) {
        const pattern = `%${q}%`;
        query.andWhere((qb) => {
          qb.whereRaw('LOWER(title) LIKE LOWER(?)', [pattern])
            .orWhereRaw('LOWER(description) LIKE LOWER(?)', [pattern])
            .orWhereRaw('LOWER(content) LIKE LOWER(?)', [pattern]);
        });
      }
      const rows = (await query.orderBy('sort_order', 'asc').orderBy('created_at', 'asc')) as Array<Record<string, unknown>>;
      res.json({ success: true, count: rows.length, topics: rows.map(formatHelpTopic) });
    } catch (err) {
      next(err);
    }
  },

  async getPublicHelpTopicBySlug(req: Request, res: Response, next: NextFunction) {
    try {
      const slug = String(req.params.slug || '').trim().toLowerCase();
      const row = await db('help_topics').where({ slug, is_published: true }).first();
      if (!row) throw new HttpError(404, 'Help topic not found', 'NOT_FOUND');
      res.json({ success: true, topic: formatHelpTopic(row) });
    } catch (err) {
      next(err);
    }
  },

  async getPublicAbout(_req: Request, res: Response, next: NextFunction) {
    try {
      const [aboutRow, policies] = await Promise.all([
        db('app_about_settings').where({ key: 'default' }).first(),
        db('legal_policies').where({ is_published: true }).orderBy('sort_order', 'asc').orderBy('created_at', 'asc'),
      ]);
      res.json({
        success: true,
        about: formatAbout(aboutRow),
        policies: (policies as Array<Record<string, unknown>>).map(formatPolicy),
      });
    } catch (err) {
      next(err);
    }
  },
};
