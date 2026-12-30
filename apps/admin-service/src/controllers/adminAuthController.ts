import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction } from 'express';
import { HttpError, signAccessToken, timingSafeEqualStr } from '@infliq/shared';
import { ADMIN_JWT_SECRET, db } from '../config';
import { adminBootstrapSchema, adminLoginSchema, AdminModel } from '../models/admin';

export const adminAuthController = {
  // Creates the initial super_admin ONLY when no admins exist in infliq_admin
  async bootstrap(req: Request, res: Response, next: NextFunction) {
    try {
      const requiredBootstrapSecret = process.env.ADMIN_BOOTSTRAP_SECRET?.trim();
      if (process.env.NODE_ENV === 'production' || requiredBootstrapSecret) {
        const provided = String(req.headers['x-bootstrap-secret'] || '');
        if (!requiredBootstrapSecret || !provided || !timingSafeEqualStr(provided, requiredBootstrapSecret)) {
          throw new HttpError(403, 'Valid x-bootstrap-secret header is required for admin bootstrap', 'FORBIDDEN');
        }
      }
      const existingCount = await AdminModel.countAll();
      if (existingCount > 0) {
        throw new HttpError(403, 'Admin bootstrap already completed', 'FORBIDDEN');
      }
      const { email, name, password } = adminBootstrapSchema.parse(req.body);
      const passwordHash = await bcrypt.hash(password, 12);
      const admin = await AdminModel.create({
        email: email.toLowerCase(),
        name,
        password_hash: passwordHash,
        role: 'super_admin',
      });
      const accessToken = signAccessToken({ sub: admin.id, username: admin.email, role: 'admin' }, ADMIN_JWT_SECRET);
      res.status(201).json({
        success: true,
        admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role },
        accessToken,
      });
    } catch (err) {
      next(err);
    }
  },

  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, password } = adminLoginSchema.parse(req.body);
      const admin = await AdminModel.findActiveByEmail(email);
      if (!admin || !(await bcrypt.compare(password, admin.password_hash))) {
        throw new HttpError(401, 'Invalid admin credentials', 'UNAUTHORIZED');
      }
      const now = new Date();
      await db('admins').where({ id: admin.id }).update({ last_login_at: now });
      const accessToken = signAccessToken(
        { sub: admin.id, username: admin.email, role: 'admin' },
        ADMIN_JWT_SECRET
      );
      res.json({
        success: true,
        admin: {
          id: admin.id,
          email: admin.email,
          name: admin.name,
          role: admin.role,
          lastLoginAt: now.toISOString(),
          previousLoginAt: admin.last_login_at || null,
        },
        accessToken,
      });
    } catch (err) {
      next(err);
    }
  },
};
