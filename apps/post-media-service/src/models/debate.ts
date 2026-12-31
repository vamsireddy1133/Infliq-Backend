import { z } from 'zod';

export const createDebateSchema = z.object({
  topic: z.string().min(5).max(240),
  description: z.string().max(2000).default(''),
  category: z.string().max(60).default('general'),
  options: z
    .array(z.string().trim().min(1).max(100))
    .min(2)
    .max(4)
    .refine((opts) => new Set(opts.map((o) => o.toLowerCase())).size === opts.length, 'Debate options must be different')
    .default(['Agree', 'Disagree']),
  closesAt: z.string().datetime().nullable().optional(),
});
