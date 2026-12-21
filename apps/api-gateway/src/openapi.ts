export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Infliq API (Phase 1 — Mobile & Web)',
    version: '2.1.0',
    description:
      'Single API Gateway for Infliq Phase 1 services. Auth & User Service is aligned with all Mobile & Web Figma screens (Login, Register + OTP, Forgot/Reset Password, Personal Info, Password & Security, Notification Preferences, Language, Accessibility, Verified, and Account Tools).',
  },
  servers: [
    { url: 'http://localhost:3000', description: 'Local Development' },
    { url: 'https://api.infliq.com', description: 'Production' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
  },
  paths: {
    '/health': { get: { summary: 'Gateway health check', responses: { '200': { description: 'OK' } } } },

    // Auth (Mobile + Web)
    '/api/auth/otp/send': { post: { tags: ['Auth'], summary: 'Send 6-digit OTP (phone or email)', responses: { '200': { description: 'Sent' } } } },
    '/api/auth/otp/verify': { post: { tags: ['Auth'], summary: 'Verify 6-digit OTP', responses: { '200': { description: 'Verified' } } } },
    '/api/auth/register': { post: { tags: ['Auth'], summary: 'Register (Mobile: phone+otp+username+password, Web: email/phone+username+password)', responses: { '201': { description: 'Created' } } } },
    '/api/auth/login': { post: { tags: ['Auth'], summary: 'Login with username, email, or mobile + rememberMe', responses: { '200': { description: 'OK' } } } },
    '/api/auth/refresh': { post: { tags: ['Auth'], summary: 'Rotate refresh token & issue new access token', responses: { '200': { description: 'OK' } } } },
    '/api/auth/logout': { post: { tags: ['Auth'], summary: 'Revoke current refresh token', responses: { '200': { description: 'OK' } } } },
    '/api/auth/forgot-password': { post: { tags: ['Auth'], summary: 'Send password reset code to email or mobile', responses: { '200': { description: 'Sent' } } } },
    '/api/auth/reset-password': { post: { tags: ['Auth'], summary: 'Reset password using code & revoke all sessions', responses: { '200': { description: 'Reset' } } } },
    '/api/auth/change-password': { post: { tags: ['Security'], summary: 'Change password (authenticated)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Updated' } } } },
    '/api/auth/sessions': {
      get: { tags: ['Security'], summary: 'List active devices/sessions ("Where you\'re logged in")', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      delete: { tags: ['Security'], summary: 'Sign out all other sessions', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/auth/sessions/{sessionId}': {
      delete: { tags: ['Security'], summary: 'Revoke a specific device session', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },

    // Profile, Security & Settings (Mobile + Web)
    '/api/users/me': {
      get: { tags: ['Profile'], summary: 'Get Personal Information (name, username, email, phone, location, bio, avatar)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      patch: { tags: ['Profile'], summary: 'Update Personal Information (syncs Redis user:summary)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/users/{id}': { get: { tags: ['Profile'], summary: 'Get public user profile', responses: { '200': { description: 'OK' } } } },
    '/api/users/me/security': {
      get: { tags: ['Security'], summary: 'Get 2FA, login alerts, recovery contacts & active sessions', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      patch: { tags: ['Security'], summary: 'Toggle 2FA or login alerts', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/users/me/preferences': { get: { tags: ['Settings'], summary: 'Get Notification, Language & Accessibility preferences', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/users/me/preferences/notifications': { patch: { tags: ['Settings'], summary: 'Update Notification Preferences (7 toggles)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/users/me/preferences/language': { patch: { tags: ['Settings'], summary: 'Update App Language', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/users/me/preferences/accessibility': { patch: { tags: ['Settings'], summary: 'Update Accessibility toggles (contrast, motion, autoplay, captions, image descriptions)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/users/me/verification-request': {
      get: { tags: ['Verified'], summary: 'Get verification badge eligibility & request status', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      post: { tags: ['Verified'], summary: 'Submit Verified badge application', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } },
    },
    '/api/users/me/account-type': { patch: { tags: ['Account Tools'], summary: 'Switch account type (personal | creator | business)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/users/me/data-export': {
      post: { tags: ['Account Tools'], summary: 'Request "Download your information" export', security: [{ bearerAuth: [] }], responses: { '202': { description: 'Queued' } } },
      get: { tags: ['Account Tools'], summary: 'List data export requests', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/users/me/deactivate': { post: { tags: ['Account Tools'], summary: 'Temporarily deactivate account', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Deactivated' } } } },
    '/api/users/me/delete-request': { post: { tags: ['Account Tools'], summary: 'Schedule permanent account deletion (30-day grace)', security: [{ bearerAuth: [] }], responses: { '202': { description: 'Scheduled' } } } },

    // Other Phase 1 Services
    '/api/social/follow/{targetUserId}': {
      post: { tags: ['Social'], summary: 'Follow user', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      delete: { tags: ['Social'], summary: 'Unfollow user', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/posts': {
      post: { tags: ['Posts & Media'], summary: 'Create post', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } },
      get: { tags: ['Posts & Media'], summary: 'List recent posts (hydrated via Redis MGET)', responses: { '200': { description: 'OK' } } },
    },
    '/api/media/presign': { post: { tags: ['Posts & Media'], summary: 'Get direct-to-S3 pre-signed upload URL', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/feed/home': { get: { tags: ['Feed'], summary: 'Get cached home timeline', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/engagement/posts/{postId}/like': {
      post: { tags: ['Engagement'], summary: 'Like a post', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      delete: { tags: ['Engagement'], summary: 'Unlike a post', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/engagement/posts/{postId}/comments': {
      post: { tags: ['Engagement'], summary: 'Add comment', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } },
      get: { tags: ['Engagement'], summary: 'List comments', responses: { '200': { description: 'OK' } } },
    },
    '/api/admin/login': { post: { tags: ['Admin'], summary: 'Admin login (isolated)', responses: { '200': { description: 'OK' } } } },
    '/api/admin/reports': { get: { tags: ['Admin'], summary: 'Moderation queue', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/payments/orders': { post: { tags: ['Payments'], summary: 'Create idempotent payment order/intent', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } } },
    '/api/payments/webhooks/razorpay': { post: { tags: ['Payments'], summary: 'Razorpay webhook receiver', responses: { '200': { description: 'OK' } } } },
    '/api/payments/webhooks/stripe': { post: { tags: ['Payments'], summary: 'Stripe webhook receiver', responses: { '200': { description: 'OK' } } } },
  },
};
