import bcrypt from 'bcryptjs';
import type { Request, Response, NextFunction } from 'express';
import { HttpError, signAccessToken } from '@infliq/shared';
import { ADMIN_JWT_SECRET } from '../config';
import { adminLoginSchema, AdminModel } from '../models/admin';

export const adminAuthController = {
  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const { email, password } = adminLoginSchema.parse(req.body);
      const admin = await AdminModel.findActiveByEmail(email);
      if (!admin || !(await bcrypt.compare(password, admin.password_hash))) {
        throw new HttpError(401, 'Invalid admin credentials', 'UNAUTHORIZED');
      }
      const accessToken = signAccessToken(
        { sub: admin.id, username: admin.email, role: 'admin' },
        ADMIN_JWT_SECRET
      );
      res.json({
        success: true,
        admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role },
        accessToken,
      });
    } catch (err) {
      next(err);
    }
  },
};
