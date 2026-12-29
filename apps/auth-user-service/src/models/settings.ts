import { z } from 'zod';
import { db } from '../config';

// Matches Notification Preferences, Language, and Accessibility screens (Mobile & Web)
export const updateNotificationPrefsSchema = z.object({
  pauseAll: z.boolean().optional(),
  pushLikesComments: z.boolean().optional(),
  pushMessagesCalls: z.boolean().optional(),
  pushFollowersRequests: z.boolean().optional(),
  pushLiveVideo: z.boolean().optional(),
  pushRecommendations: z.boolean().optional(),
  emailNotifications: z.boolean().optional(),
});

export const updateLanguageSchema = z.object({
  appLanguage: z.string().min(2).max(16),
});

export const updateAccessibilitySchema = z.object({
  increaseContrast: z.boolean().optional(),
  reduceMotion: z.boolean().optional(),
  autoplayVideos: z.boolean().optional(),
  showCaptions: z.boolean().optional(),
  imageDescriptions: z.boolean().optional(),
  textSize: z.enum(['small', 'medium', 'large', 'xlarge']).optional(),
});

export const updateSecurityPrefsSchema = z.object({
  twoFactorEnabled: z.boolean().optional(),
  loginAlertsEnabled: z.boolean().optional(),
});

export const verificationRequestSchema = z.object({
  fullName: z.string().min(2).max(120),
  category: z.enum(['creator', 'public_figure', 'brand', 'media']),
  documentType: z.enum(['passport', 'national_id', 'drivers_license', 'business_doc']),
  documentUrl: z.string().url(),
  notes: z.string().max(500).optional(),
});

export const accountTypeSchema = z.object({
  accountType: z.enum(['personal', 'creator', 'business']),
});

export const dataExportSchema = z.object({
  format: z.enum(['json', 'html']).default('json'),
});

export const deleteAccountSchema = z.object({
  password: z.string().min(1),
  reason: z.string().max(500).optional(),
});

export const SettingsModel = {
  async getOrCreatePreferences(userId: string) {
    let prefs = await db('user_preferences').where({ user_id: userId }).first();
    if (!prefs) {
      [prefs] = await db('user_preferences')
        .insert({ user_id: userId })
        .onConflict('user_id')
        .merge()
        .returning('*');
    }
    return prefs;
  },

  async updatePreferences(userId: string, fields: Record<string, unknown>) {
    await this.getOrCreatePreferences(userId);
    const [updated] = await db('user_preferences')
      .where({ user_id: userId })
      .update({ ...fields, updated_at: db.fn.now() })
      .returning('*');
    return updated;
  },

  async createVerificationRequest(userId: string, input: z.infer<typeof verificationRequestSchema>) {
    const [req] = await db('verification_requests')
      .insert({
        user_id: userId,
        full_name: input.fullName,
        category: input.category,
        document_type: input.documentType,
        document_url: input.documentUrl,
        notes: input.notes || '',
      })
      .returning('*');
    return req;
  },

  getLatestVerificationRequest(userId: string) {
    return db('verification_requests').where({ user_id: userId }).orderBy('created_at', 'desc').first();
  },

  listVerificationRequests(status = 'pending', limit = 100) {
    return db('verification_requests').where({ status }).orderBy('created_at', 'asc').limit(limit);
  },

  async reviewVerificationRequest(id: string, status: 'approved' | 'rejected', reviewNote: string) {
    const [updated] = await db('verification_requests')
      .where({ id })
      .update({ status, review_note: reviewNote, updated_at: db.fn.now() })
      .returning('*');
    return updated;
  },

  async createDataExport(userId: string, format: string) {
    const [row] = await db('data_export_requests')
      .insert({ user_id: userId, format, status: 'queued' })
      .returning('*');
    return row;
  },

  listDataExports(userId: string) {
    return db('data_export_requests').where({ user_id: userId }).orderBy('created_at', 'desc').limit(10);
  },

  async scheduleAccountDeletion(userId: string, reason: string) {
    const scheduledFor = new Date(Date.now() + 30 * 86400 * 1000); // 30-day grace period
    const [row] = await db('account_deletion_requests')
      .insert({ user_id: userId, reason, status: 'scheduled', scheduled_for: scheduledFor })
      .returning('*');
    return row;
  },
};
