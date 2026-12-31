import { z } from 'zod';
import { db } from '../config';

export const createReportSchema = z.object({
  targetType: z.enum(['post', 'story', 'comment', 'user', 'community']),
  targetId: z.string().uuid(),
  reason: z.string().min(2).max(80),
  details: z.string().max(1000).optional(),
});

export const updateReportStatusSchema = z.object({
  status: z.enum(['open', 'resolved', 'dismissed']),
});

export const ReportModel = {
  async create(reporterId: string, input: z.infer<typeof createReportSchema>) {
    // Deduplicate open reports from the same reporter for the same target
    const existing = await db('content_reports')
      .where({
        reporter_id: reporterId,
        target_type: input.targetType,
        target_id: input.targetId,
        status: 'open',
      })
      .first();
    if (existing) return existing;

    const [report] = await db('content_reports')
      .insert({
        reporter_id: reporterId,
        target_type: input.targetType,
        target_id: input.targetId,
        reason: input.reason,
        details: input.details || '',
      })
      .returning('*');
    return report;
  },

  listByStatus(status: string, limit = 100) {
    return db('content_reports').where({ status }).orderBy('created_at', 'desc').limit(limit);
  },

  async updateStatus(id: string, status: string) {
    const [updated] = await db('content_reports')
      .where({ id })
      .update({ status, updated_at: db.fn.now() })
      .returning('*');
    return updated;
  },
};
