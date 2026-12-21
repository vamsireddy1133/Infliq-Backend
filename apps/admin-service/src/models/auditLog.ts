import { db } from '../config';

export const AuditLogModel = {
  record(adminId: string, action: string, targetType: string, targetId: string, metadata: Record<string, unknown> = {}) {
    return db('audit_logs').insert({
      admin_id: adminId,
      action,
      target_type: targetType,
      target_id: targetId,
      metadata: JSON.stringify(metadata),
    });
  },

  listRecent(limit: number) {
    return db('audit_logs').orderBy('created_at', 'desc').limit(limit);
  },
};
