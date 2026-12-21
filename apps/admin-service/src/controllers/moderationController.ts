import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { AUTH_SERVICE_URL, ENGAGEMENT_SERVICE_URL, POSTS_SERVICE_URL } from '../config';
import { AuditLogModel } from '../models/auditLog';
import { internalFetch } from '../services/internalClient';

export const moderationController = {
  async listUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Number(req.query.limit || 50);
      const offset = Number(req.query.offset || 0);
      const data = await internalFetch(`${AUTH_SERVICE_URL}/internal/users?limit=${limit}&offset=${offset}`);
      res.json(data);
    } catch (err) {
      next(err);
    }
  },

  async updateUserStatus(req: Request, res: Response, next: NextFunction) {
    try {
      const { status, reason } = z
        .object({ status: z.enum(['active', 'suspended', 'banned']), reason: z.string().max(300).optional() })
        .parse(req.body);
      const data = await internalFetch(`${AUTH_SERVICE_URL}/internal/users/${req.params.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await AuditLogModel.record(req.user!.sub, 'user.status.updated', 'user', req.params.id, { status, reason });
      res.json(data);
    } catch (err) {
      next(err);
    }
  },

  async updateUserVerification(req: Request, res: Response, next: NextFunction) {
    try {
      const { isVerified } = z.object({ isVerified: z.boolean() }).parse(req.body);
      const data = await internalFetch(`${AUTH_SERVICE_URL}/internal/users/${req.params.id}/verification`, {
        method: 'PATCH',
        body: JSON.stringify({ isVerified }),
      });
      await AuditLogModel.record(req.user!.sub, 'user.verification.updated', 'user', req.params.id, { isVerified });
      res.json(data);
    } catch (err) {
      next(err);
    }
  },

  async removePost(req: Request, res: Response, next: NextFunction) {
    try {
      const { reason } = z.object({ reason: z.string().max(300).optional() }).parse(req.body || {});
      const data = await internalFetch(`${POSTS_SERVICE_URL}/internal/posts/${req.params.id}/remove`, {
        method: 'PATCH',
      });
      await AuditLogModel.record(req.user!.sub, 'post.removed', 'post', req.params.id, { reason });
      res.json(data);
    } catch (err) {
      next(err);
    }
  },

  async listReports(req: Request, res: Response, next: NextFunction) {
    try {
      const status = String(req.query.status || 'open');
      const data = await internalFetch(`${ENGAGEMENT_SERVICE_URL}/internal/reports?status=${encodeURIComponent(status)}`);
      res.json(data);
    } catch (err) {
      next(err);
    }
  },

  async resolveReport(req: Request, res: Response, next: NextFunction) {
    try {
      const { status } = z.object({ status: z.enum(['open', 'resolved', 'dismissed']) }).parse(req.body);
      const data = await internalFetch(`${ENGAGEMENT_SERVICE_URL}/internal/reports/${req.params.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await AuditLogModel.record(req.user!.sub, 'report.updated', 'report', req.params.id, { status });
      res.json(data);
    } catch (err) {
      next(err);
    }
  },

  async listAuditLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const limit = Math.min(Number(req.query.limit || 50), 200);
      const logs = await AuditLogModel.listRecent(limit);
      res.json({ success: true, logs });
    } catch (err) {
      next(err);
    }
  },

  async listVerificationRequests(req: Request, res: Response, next: NextFunction) {
    try {
      const status = String(req.query.status || 'pending');
      const data = await internalFetch(
        `${AUTH_SERVICE_URL}/internal/users/verification-requests?status=${encodeURIComponent(status)}`
      );
      res.json(data);
    } catch (err) {
      next(err);
    }
  },

  async reviewVerificationRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const { status, reviewNote } = z
        .object({ status: z.enum(['approved', 'rejected']), reviewNote: z.string().max(500).optional() })
        .parse(req.body);
      const data = await internalFetch(`${AUTH_SERVICE_URL}/internal/users/verification-requests/${req.params.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reviewNote }),
      });
      await AuditLogModel.record(req.user!.sub, 'verification.reviewed', 'verification_request', req.params.id, {
        status,
        reviewNote,
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  },

  async getDashboard(_req: Request, res: Response, next: NextFunction) {
    try {
      const [reportsRes, verificationsRes, recentLogs] = await Promise.all([
        internalFetch(`${ENGAGEMENT_SERVICE_URL}/internal/reports?status=open`).catch(() => ({ reports: [] })),
        internalFetch(`${AUTH_SERVICE_URL}/internal/users/verification-requests?status=pending`).catch(() => ({
          requests: [],
        })),
        AuditLogModel.listRecent(10),
      ]);
      res.json({
        success: true,
        summary: {
          openReportsCount: ((reportsRes as { reports?: unknown[] }).reports || []).length,
          pendingVerificationsCount: ((verificationsRes as { requests?: unknown[] }).requests || []).length,
        },
        recentAuditLogs: recentLogs,
      });
    } catch (err) {
      next(err);
    }
  },
};
