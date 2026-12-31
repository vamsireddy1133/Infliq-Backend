import { after, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import * as config from '../config';
import { moderationController } from '../controllers/moderationController';
import { AuditLogModel } from '../models/auditLog';

after(async () => {
  await config.db.destroy();
  (config as { redis?: { disconnect(): void } }).redis?.disconnect();
});

async function call(query: Record<string, string>) {
  let body: Record<string, unknown> | undefined;
  let error: unknown;
  await moderationController.listAuditLogs(
    { query } as unknown as Request,
    { json: (b: Record<string, unknown>) => (body = b) } as unknown as Response,
    (e?: unknown) => (error = e)
  );
  return { body, error };
}

it('pages audit logs and reports total and hasMore', async () => {
  const m = mock.method(AuditLogModel, 'listPage', async () => ({ logs: [{ id: 1 }, { id: 2 }], total: 5 }));
  const first = await call({ limit: '2', offset: '2' });
  assert.deepEqual(m.mock.calls[0].arguments, [2, 2]);
  assert.deepEqual(first.body, { success: true, logs: [{ id: 1 }, { id: 2 }], total: 5, limit: 2, offset: 2, hasMore: true });
  assert.equal((await call({ offset: '3' })).body?.hasMore, false);
  await call({ limit: '999' });
  assert.deepEqual(m.mock.calls[2].arguments, [200, 0]);
  const invalid: Array<Record<string, string>> = [{ offset: '-1' }, { limit: 'abc' }];
  for (const query of invalid) assert.ok((await call(query)).error);
  assert.equal(m.mock.callCount(), 3);
});
