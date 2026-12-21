import type { Request, Response, NextFunction } from 'express';
import { HttpError } from '@infliq/shared';
import { createReportSchema, ReportModel, updateReportStatusSchema } from '../models/report';

export const reportController = {
  async createReport(req: Request, res: Response, next: NextFunction) {
    try {
      const input = createReportSchema.parse(req.body);
      const report = await ReportModel.create(req.user!.sub, input);
      res.status(201).json({ success: true, report });
    } catch (err) {
      next(err);
    }
  },

  async listInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const status = String(req.query.status || 'open');
      const reports = await ReportModel.listByStatus(status);
      res.json({ success: true, reports });
    } catch (err) {
      next(err);
    }
  },

  async updateStatusInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const { status } = updateReportStatusSchema.parse(req.body);
      const updated = await ReportModel.updateStatus(req.params.id, status);
      if (!updated) throw new HttpError(404, 'Report not found', 'NOT_FOUND');
      res.json({ success: true, report: updated });
    } catch (err) {
      next(err);
    }
  },
};
