import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { assertUuid, HttpError, revokeAllUserAccessTokens } from '@infliq/shared';
import { db, redis } from '../config';
import { AuthModel } from '../models/auth';
import { ProfileModel, toUserSummary } from '../models/profile';
import { syncUserSummaryCache } from '../services/userCacheService';

function pageParams(req: Request) {
  const limit = Math.min(Math.max(Number(req.query.limit || 50), 1), 200);
  const offset = Math.max(Number(req.query.offset || 0), 0);
  return { limit, offset };
}

function mapTicket(r: Record<string, unknown>) {
  return {
    id: r.id,
    userId: r.user_id,
    username: r.username || null,
    userEmail: r.email || null,
    category: r.category,
    subject: r.subject,
    description: r.description,
    attachmentUrl: r.attachment_url || null,
    status: r.status,
    adminReply: r.admin_reply || null,
    repliedAt: r.replied_at || null,
    resolvedBy: r.resolved_by || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export const adminOpsController = {
  // ===== SUPPORT TICKETS =====
  async listTickets(req: Request, res: Response, next: NextFunction) {
    try {
      const { limit, offset } = pageParams(req);
      const status = String(req.query.status || '').trim();
      const q = String(req.query.q || '').trim();
      const base = () => {
        const query = db('support_tickets as t').leftJoin('users as u', 'u.id', 't.user_id');
        if (status && status !== 'all') query.where('t.status', status);
        if (q) {
          const pattern = `%${q}%`;
          query.andWhere((qb) => {
            qb.whereRaw('LOWER(t.subject) LIKE LOWER(?)', [pattern])
              .orWhereRaw('LOWER(t.description) LIKE LOWER(?)', [pattern])
              .orWhereRaw('LOWER(u.username) LIKE LOWER(?)', [pattern]);
          });
        }
        return query;
      };
      const [countRow, rows, statusRows] = await Promise.all([
        base().count('* as cnt').first(),
        base()
          .select('t.*', 'u.username', 'u.email')
          .orderBy('t.created_at', 'desc')
          .limit(limit)
          .offset(offset),
        db('support_tickets').select('status').count('* as cnt').groupBy('status'),
      ]);
      const counts: Record<string, number> = {};
      for (const r of statusRows as Array<{ status: string; cnt: string | number }>) counts[r.status] = Number(r.cnt);
      res.json({
        success: true,
        total: Number(countRow?.cnt || 0),
        counts,
        tickets: (rows as Array<Record<string, unknown>>).map(mapTicket),
      });
    } catch (err) {
      next(err);
    }
  },

  async updateTicket(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'ticketId');
      const body = z
        .object({
          status: z.enum(['open', 'in_progress', 'resolved', 'closed']).optional(),
          adminReply: z.string().trim().min(1).max(3000).optional(),
          adminName: z.string().max(120).optional(),
        })
        .parse(req.body);
      if (!body.status && !body.adminReply) {
        throw new HttpError(400, 'Provide status and/or adminReply', 'BAD_REQUEST');
      }
      const fields: Record<string, unknown> = { updated_at: db.fn.now() };
      if (body.status) fields.status = body.status;
      if (body.adminReply) {
        fields.admin_reply = body.adminReply;
        fields.replied_at = db.fn.now();
        if (!body.status) fields.status = 'in_progress';
      }
      if (body.status === 'resolved' || body.status === 'closed') fields.resolved_by = body.adminName || 'admin';
      const [updated] = await db('support_tickets').where({ id }).update(fields).returning('*');
      if (!updated) throw new HttpError(404, 'Support ticket not found', 'NOT_FOUND');
      res.json({ success: true, ticket: mapTicket(updated) });
    } catch (err) {
      next(err);
    }
  },

  // ===== ACCOUNT DELETION REQUEST QUEUE =====
  async listDeletionRequests(req: Request, res: Response, next: NextFunction) {
    try {
      const { limit, offset } = pageParams(req);
      const status = String(req.query.status || '').trim();
      const query = db('account_deletion_requests as r').leftJoin('users as u', 'u.id', 'r.user_id');
      if (status && status !== 'all') query.where('r.status', status);
      const rows = await query
        .select('r.*', 'u.username', 'u.email', 'u.account_status')
        .orderBy('r.created_at', 'desc')
        .limit(limit)
        .offset(offset);
      res.json({
        success: true,
        count: rows.length,
        requests: (rows as Array<Record<string, unknown>>).map((r) => ({
          id: r.id,
          userId: r.user_id,
          username: r.username || null,
          userEmail: r.email || null,
          accountStatus: r.account_status || null,
          reason: r.reason || '',
          status: r.status,
          scheduledFor: r.scheduled_for,
          processedAt: r.processed_at || null,
          processedBy: r.processed_by || null,
          createdAt: r.created_at,
        })),
      });
    } catch (err) {
      next(err);
    }
  },

  async processDeletionRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'requestId');
      const { action, adminName } = z
        .object({ action: z.enum(['cancel', 'execute']), adminName: z.string().max(120).optional() })
        .parse(req.body);

      const request = await db('account_deletion_requests').where({ id }).first();
      if (!request) throw new HttpError(404, 'Deletion request not found', 'NOT_FOUND');
      if (request.status !== 'scheduled') {
        throw new HttpError(409, `Request is already ${request.status}`, 'CONFLICT');
      }
      const userId = String(request.user_id);

      if (action === 'cancel') {
        await db('account_deletion_requests')
          .where({ id })
          .update({ status: 'cancelled', processed_at: db.fn.now(), processed_by: adminName || 'admin', updated_at: db.fn.now() });
        const restored = await ProfileModel.updateProfile(userId, { account_status: 'active', deactivated_at: null });
        if (restored) await syncUserSummaryCache(toUserSummary(restored));
        res.json({ success: true, id, status: 'cancelled' });
        return;
      }

      // execute: irreversibly anonymize the account, revoke all sessions & mark deleted
      const randomHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
      const tag = userId.replace(/-/g, '').slice(0, 10);
      await db.transaction(async (trx) => {
        await trx('users').where({ id: userId }).update({
          username: `deleted_${tag}`,
          email: null,
          phone: null,
          name: 'Deleted User',
          bio: '',
          avatar: null,
          location: null,
          password_hash: randomHash,
          account_status: 'deleted',
          is_verified: false,
          updated_at: trx.fn.now(),
        });
        await trx('account_deletion_requests')
          .where({ id })
          .update({ status: 'completed', processed_at: trx.fn.now(), processed_by: adminName || 'admin', updated_at: trx.fn.now() });
      });
      await AuthModel.revokeAllUserSessions(userId);
      await revokeAllUserAccessTokens(redis, userId);
      const anonymized = await ProfileModel.findById(userId);
      if (anonymized) await syncUserSummaryCache(toUserSummary(anonymized));
      res.json({ success: true, id, status: 'completed', anonymized: true });
    } catch (err) {
      next(err);
    }
  },

  // ===== DATA EXPORT REQUEST QUEUE =====
  async listExportRequests(req: Request, res: Response, next: NextFunction) {
    try {
      const { limit, offset } = pageParams(req);
      const status = String(req.query.status || '').trim();
      const query = db('data_export_requests as r').leftJoin('users as u', 'u.id', 'r.user_id');
      if (status && status !== 'all') query.where('r.status', status);
      const rows = await query
        .select('r.*', 'u.username', 'u.email')
        .orderBy('r.created_at', 'desc')
        .limit(limit)
        .offset(offset);
      res.json({
        success: true,
        count: rows.length,
        requests: (rows as Array<Record<string, unknown>>).map((r) => ({
          id: r.id,
          userId: r.user_id,
          username: r.username || null,
          userEmail: r.email || null,
          format: r.format,
          status: r.status,
          downloadUrl: r.download_url || null,
          expiresAt: r.expires_at || null,
          processedAt: r.processed_at || null,
          createdAt: r.created_at,
        })),
      });
    } catch (err) {
      next(err);
    }
  },

  async updateExportRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const id = assertUuid(req.params.id, 'requestId');
      const body = z
        .object({
          status: z.enum(['queued', 'processing', 'ready', 'failed']),
          downloadUrl: z.string().url().optional(),
          expiresInDays: z.number().int().min(1).max(30).optional(),
        })
        .parse(req.body);
      if (body.status === 'ready' && !body.downloadUrl) {
        throw new HttpError(400, 'downloadUrl is required when status is ready', 'BAD_REQUEST');
      }
      const fields: Record<string, unknown> = { status: body.status, updated_at: db.fn.now() };
      if (body.downloadUrl) fields.download_url = body.downloadUrl;
      if (body.status === 'ready') {
        fields.expires_at = new Date(Date.now() + (body.expiresInDays || 7) * 86400 * 1000);
        fields.processed_at = db.fn.now();
      }
      const [updated] = await db('data_export_requests').where({ id }).update(fields).returning('*');
      if (!updated) throw new HttpError(404, 'Export request not found', 'NOT_FOUND');
      res.json({ success: true, request: { id: updated.id, status: updated.status, downloadUrl: updated.download_url || null } });
    } catch (err) {
      next(err);
    }
  },
};
