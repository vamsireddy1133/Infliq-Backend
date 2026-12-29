import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { assertUuid, HttpError } from '@infliq/shared';
import { db } from '../config';
import { hashToken } from '../models/auth';
import { ProfileModel, toUserSummary } from '../models/profile';
import { SettingsModel } from '../models/settings';
import { syncUserSummaryCache } from '../services/userCacheService';

const createTicketSchema = z.object({
  category: z.enum(['bug', 'account', 'billing', 'safety', 'feature', 'general']).default('general'),
  subject: z.string().min(3).max(200),
  description: z.string().min(5).max(3000),
  attachmentUrl: z.string().url().nullable().optional(),
});

export const toolsAndSupportController = {
  // ===== #16 TIME SPENT & DATA SAVER =====
  async getTimeSpent(req: Request, res: Response, next: NextFunction) {
    try {
      const days = Math.min(Math.max(Number(req.query.days || 7), 1), 30);
      const rows = await db('user_time_spent')
        .where({ user_id: req.user!.sub })
        .orderBy('day', 'desc')
        .limit(days);
      const totalSeconds = rows.reduce((s: number, r: Record<string, unknown>) => s + Number(r.seconds || 0), 0);
      const avgDailySeconds = rows.length ? Math.round(totalSeconds / rows.length) : 0;
      res.json({ success: true, totalSeconds, avgDailySeconds, daily: rows });
    } catch (err) {
      next(err);
    }
  },

  async logTimeSpent(req: Request, res: Response, next: NextFunction) {
    try {
      const { seconds, day: requestedDay } = z
        .object({
          seconds: z.number().int().min(1).max(86400),
          day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        })
        .parse(req.body);
      const todayUtc = new Date();
      let day = todayUtc.toISOString().slice(0, 10);
      if (requestedDay) {
        const diffDays = Math.abs(new Date(`${requestedDay}T00:00:00Z`).getTime() - todayUtc.getTime()) / 86400000;
        if (diffDays <= 1.5) day = requestedDay;
      }
      await db.raw(
        `INSERT INTO user_time_spent (user_id, day, seconds, updated_at)
         VALUES (?, ?, LEAST(?, 86400), NOW())
         ON CONFLICT (user_id, day)
         DO UPDATE SET seconds = LEAST(user_time_spent.seconds + EXCLUDED.seconds, 86400), updated_at = NOW()`,
        [req.user!.sub, day, seconds]
      );
      const row = await db('user_time_spent').where({ user_id: req.user!.sub, day }).first();
      res.json({ success: true, day, seconds: Number(row?.seconds || seconds) });
    } catch (err) {
      next(err);
    }
  },

  async updateDataSaver(req: Request, res: Response, next: NextFunction) {
    try {
      const { dataSaver } = z.object({ dataSaver: z.boolean() }).parse(req.body);
      const updated = await SettingsModel.updatePreferences(req.user!.sub, { data_saver: dataSaver });
      res.json({ success: true, dataSaver: Boolean(updated.data_saver) });
    } catch (err) {
      next(err);
    }
  },

  // ===== #17 SUPPORT TICKETS =====
  async createTicket(req: Request, res: Response, next: NextFunction) {
    try {
      const input = createTicketSchema.parse(req.body);
      const [ticket] = await db('support_tickets')
        .insert({
          user_id: req.user!.sub,
          category: input.category,
          subject: input.subject,
          description: input.description,
          attachment_url: input.attachmentUrl ?? null,
          status: 'open',
        })
        .returning('*');
      res.status(201).json({ success: true, ticket });
    } catch (err) {
      next(err);
    }
  },

  async listTickets(req: Request, res: Response, next: NextFunction) {
    try {
      const tickets = await db('support_tickets')
        .where({ user_id: req.user!.sub })
        .orderBy('created_at', 'desc')
        .limit(50);
      res.json({ success: true, tickets });
    } catch (err) {
      next(err);
    }
  },

  async getTicket(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'ticketId');
      const ticket = await db('support_tickets').where({ id, user_id: req.user!.sub }).first();
      if (!ticket) throw new HttpError(404, 'Support ticket not found', 'NOT_FOUND');
      res.json({ success: true, ticket });
    } catch (err) {
      next(err);
    }
  },

  // ===== #18 2FA RECOVERY CODES & SECURITY EMAILS =====
  async generate2faRecoveryCodes(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.sub;
      const codes: string[] = [];
      for (let i = 0; i < 8; i++) {
        const part1 = crypto.randomBytes(2).toString('hex').toUpperCase();
        const part2 = crypto.randomBytes(2).toString('hex').toUpperCase();
        codes.push(`${part1}-${part2}`);
      }
      await db.transaction(async (trx) => {
        await trx('two_factor_recovery_codes').where({ user_id: userId }).del();
        await trx('two_factor_recovery_codes').insert(
          codes.map((c) => ({ user_id: userId, code_hash: hashToken(c), used: false }))
        );
      });
      res.status(201).json({
        success: true,
        message: 'Save these 8 one-time recovery codes in a safe place. They will not be shown again.',
        recoveryCodes: codes,
      });
    } catch (err) {
      next(err);
    }
  },

  async listSecurityEmails(req: Request, res: Response, next: NextFunction) {
    try {
      const emails = await db('security_emails')
        .where({ user_id: req.user!.sub })
        .orderBy('sent_at', 'desc')
        .limit(30);
      res.json({ success: true, emails });
    } catch (err) {
      next(err);
    }
  },

  // ===== #19 VERIFIED BADGE VISIBILITY =====
  async updateVerificationVisibility(req: Request, res: Response, next: NextFunction) {
    try {
      const { showVerifiedBadge } = z.object({ showVerifiedBadge: z.boolean() }).parse(req.body);
      const current = await ProfileModel.findById(req.user!.sub);
      if (!current) throw new HttpError(404, 'User not found', 'NOT_FOUND');
      if (!current.is_verified) {
        throw new HttpError(403, 'Only verified accounts can toggle verified badge visibility', 'NOT_VERIFIED');
      }
      const updated = await ProfileModel.updateProfile(req.user!.sub, { show_verified_badge: showVerifiedBadge });
      if (!updated) throw new HttpError(404, 'User not found', 'NOT_FOUND');
      await syncUserSummaryCache(toUserSummary(updated));
      res.json({
        success: true,
        isVerified: Boolean(updated.is_verified),
        showVerifiedBadge: Boolean(updated.show_verified_badge),
      });
    } catch (err) {
      next(err);
    }
  },
};
