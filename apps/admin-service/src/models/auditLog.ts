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

  async listPage(limit: number, offset: number) {
    const [logs, countRow] = await Promise.all([
      db('audit_logs').orderBy([{ column: 'created_at', order: 'desc' }, { column: 'id', order: 'desc' }]).limit(limit).offset(offset),
      db('audit_logs').count('* as cnt').first(),
    ]);
    return { logs, total: Number((countRow as { cnt?: string | number } | undefined)?.cnt || 0) };
  },
};
