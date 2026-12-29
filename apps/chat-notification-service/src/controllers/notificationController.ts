import type { Request, Response, NextFunction } from 'express';
import { getUserSummaries, HttpError } from '@infliq/shared';
import { redis } from '../config';
import {
  internalSendSchema,
  NotificationModel,
  registerDeviceSchema,
  unregisterDeviceSchema,
} from '../models/notification';
import { dispatchNotification } from '../services/notificationDispatcher';

export const notificationController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.user!.sub;
      const limit = Math.min(Number(req.query.limit || 30), 100);
      const offset = Math.max(Number(req.query.offset || 0), 0);
      const unreadOnly = req.query.unreadOnly === 'true';

      const [rows, unreadCount] = await Promise.all([
        NotificationModel.listByUser(userId, { limit, offset, unreadOnly }),
        NotificationModel.countUnread(userId),
      ]);

      const actorIds = rows
        .map((r: Record<string, unknown>) => (r.actor_id ? String(r.actor_id) : ''))
        .filter(Boolean);
      const summaries = await getUserSummaries(redis, actorIds);

      const notifications = rows.map((r: Record<string, unknown>) => ({
        id: String(r.id),
        type: String(r.type),
        title: String(r.title || ''),
        body: String(r.body || ''),
        targetType: r.target_type ? String(r.target_type) : null,
        targetId: r.target_id ? String(r.target_id) : null,
        data: r.data || {},
        isRead: Boolean(r.is_read),
        createdAt: r.created_at,
        actor: r.actor_id ? summaries.get(String(r.actor_id)) || null : null,
      }));

      res.json({ success: true, unreadCount, notifications });
    } catch (err) {
      next(err);
    }
  },

  async unreadCount(req: Request, res: Response, next: NextFunction) {
    try {
      const unreadCount = await NotificationModel.countUnread(req.user!.sub);
      res.json({ success: true, unreadCount });
    } catch (err) {
      next(err);
    }
  },

  async stream(req: Request, res: Response) {
    const userId = req.user!.sub;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let lastCount = -1;
    const sendUnread = async () => {
      try {
        const unreadCount = await NotificationModel.countUnread(userId);
        if (unreadCount !== lastCount) {
          lastCount = unreadCount;
          res.write(`event: unread\ndata: ${JSON.stringify({ unreadCount, ts: Date.now() })}\n\n`);
        } else {
          res.write(`: heartbeat ${Date.now()}\n\n`);
        }
      } catch {
        // non-fatal
      }
    };

    await sendUnread();
    const timer = setInterval(() => {
      void sendUnread();
    }, 15_000);

    req.on('close', () => {
      clearInterval(timer);
      res.end();
    });
  },

  async markRead(req: Request, res: Response, next: NextFunction) {
    try {
      const [updated] = await NotificationModel.markRead(req.params.id, req.user!.sub);
      if (!updated) throw new HttpError(404, 'Notification not found', 'NOT_FOUND');
      res.json({ success: true, id: updated.id, isRead: true });
    } catch (err) {
      next(err);
    }
  },

  async markAllRead(req: Request, res: Response, next: NextFunction) {
    try {
      const count = await NotificationModel.markAllRead(req.user!.sub);
      res.json({ success: true, markedRead: count });
    } catch (err) {
      next(err);
    }
  },

  async remove(req: Request, res: Response, next: NextFunction) {
    try {
      await NotificationModel.remove(req.params.id, req.user!.sub);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },

  async registerDevice(req: Request, res: Response, next: NextFunction) {
    try {
      const { token, platform, deviceName } = registerDeviceSchema.parse(req.body);
      const saved = await NotificationModel.upsertDeviceToken(req.user!.sub, token, platform, deviceName);
      res.status(201).json({
        success: true,
        device: { id: saved.id, platform: saved.platform, deviceName: saved.device_name },
      });
    } catch (err) {
      next(err);
    }
  },

  async unregisterDevice(req: Request, res: Response, next: NextFunction) {
    try {
      const { token } = unregisterDeviceSchema.parse(req.body);
      await NotificationModel.removeDeviceToken(req.user!.sub, token);
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },

  async testPush(req: Request, res: Response, next: NextFunction) {
    try {
      if (process.env.NODE_ENV === 'production' && req.user!.role === 'user') {
        throw new HttpError(403, 'Test push endpoint is restricted in production', 'FORBIDDEN');
      }
      const result = await dispatchNotification({
        userId: req.user!.sub,
        actorId: req.user!.sub,
        type: 'system',
        title: String(req.body?.title || 'INFLIQ Push Test'),
        body: String(req.body?.body || 'Firebase Push Notifications are live!'),
        data: { source: 'test-push' },
      });
      res.json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  },

  async sendInternal(req: Request, res: Response, next: NextFunction) {
    try {
      const data = internalSendSchema.parse(req.body);
      const result = await dispatchNotification(data);
      res.status(201).json({ success: true, ...result });
    } catch (err) {
      next(err);
    }
  },
};
