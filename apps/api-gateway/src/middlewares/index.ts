import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { ALLOWED_ORIGINS, RATE_LIMIT_PER_MIN } from '../config';

export const securityMiddleware = helmet();
export const corsMiddleware = cors({ origin: ALLOWED_ORIGINS, credentials: true });
export const rateLimitMiddleware = rateLimit({
  windowMs: 60 * 1000,
  max: RATE_LIMIT_PER_MIN,
  standardHeaders: true,
  legacyHeaders: false,
});
