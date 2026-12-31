export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'INFLIQ API',
    version: '2.2.0',
    description:
      'Unified Production API Gateway for INFLIQ Mobile & Web. Tap any module below to expand its endpoints, or use the global search bar above to check if an API is available.\n\n**Versioning:** every `/api/...` URL is also available as `/api/v1/...`. Unversioned URLs mean v1. Within v1, response fields are only added, never renamed or removed; breaking changes will ship as `/api/v2`. Responses carry `X-API-Version`.\n\n**Slow or failing services:** `504 GATEWAY_TIMEOUT` means the service took too long, so check before retrying a write. `503 SERVICE_UNAVAILABLE` means it is paused while it recovers: wait for the seconds in `Retry-After`.',
  },
  tags: [
    { name: 'Authentication', description: 'Login, Register, Email & Phone OTP, Firebase Phone Verify, Password Reset, Sessions & 2FA' },
    { name: 'Profile & Settings', description: 'Personal Info, Notification/Language/Accessibility Preferences, Verified Badge & Account Tools' },
    { name: 'Social Graph & Communities', description: 'Follow/Unfollow, Followers, Requests, Privacy, Block/Mute & Communities' },
    { name: 'Posts, Stories & Media', description: 'S3 Presigned Uploads, Posts, 24h Stories, Story Viewers, Shorts, Vision & Ghost Notes' },
    { name: 'Feeds', description: 'Home, Verified, Global Pulse, Ghost Notes, Explore, Shorts & Vision Feeds' },
    { name: 'Engagement', description: 'Likes, Reactions, Comments, Replies, Saves, Shares, Batch Metrics, Activity & Reports' },
    { name: 'Notifications & Push', description: 'In-App Notifications Inbox, Unread Counts & Firebase Cloud Messaging (FCM) Device Tokens' },
    { name: 'Payments', description: 'Easebuzz Payment Orders, Verification, Refunds & Webhooks' },
    { name: 'Admin', description: 'Admin Authentication, User/Content Moderation & Audit Logs' },
    { name: 'System', description: 'Gateway Health Check' },
  ],
  servers: [
    { url: '/', description: 'Production' },
    { url: 'http://localhost:3000', description: 'Local Development' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
  },
  paths: {
    '/health': { get: { tags: ['System'], summary: 'Gateway health check', responses: { '200': { description: 'OK' } } } },

    // Auth (Mobile + Web)
    '/api/auth/check-username': {
      get: {
        tags: ['Authentication'],
        'x-new': true,
        summary: 'Check if a username is valid & available (returns suggestions if taken)',
        parameters: [
          {
            name: 'username',
            in: 'query',
            required: true,
            schema: { type: 'string', example: 'johndoe' },
          },
        ],
        responses: { '200': { description: 'OK — { valid, available, suggestions }' } },
      },
    },
    '/api/auth/otp/send': {
      post: {
        tags: ['Authentication'],
        summary: 'Send 6-digit OTP (phone or email; staging static OTP: 123456)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['channel', 'target', 'purpose'],
                properties: {
                  channel: { type: 'string', enum: ['email', 'phone'], example: 'phone' },
                  target: { type: 'string', example: '8309470360' },
                  purpose: { type: 'string', enum: ['register', 'reset_password', 'login', 'verify_contact'], example: 'register' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Sent' } },
      },
    },
    '/api/auth/otp/verify': {
      post: {
        tags: ['Authentication'],
        summary: 'Verify 6-digit OTP (staging static OTP: 123456)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['target', 'purpose', 'code'],
                properties: {
                  target: { type: 'string', example: '8309470360' },
                  purpose: { type: 'string', enum: ['register', 'reset_password', 'login', 'verify_contact'], example: 'register' },
                  code: { type: 'string', example: '123456' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Verified' } },
      },
    },
    '/api/auth/firebase/verify-phone': {
      post: {
        tags: ['Authentication'],
        summary: 'Verify Firebase Phone Auth idToken & exchange for INFLIQ JWT',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['idToken'],
                properties: {
                  idToken: { type: 'string', example: 'eyJhbGciOiJSUzI1NiIs...' },
                  username: { type: 'string', example: 'vamsireddy', description: 'Required only when creating a new account' },
                  name: { type: 'string', example: 'Vamsi Reddy' },
                  email: { type: 'string', format: 'email', example: 'vamsi@example.com' },
                  password: { type: 'string', minLength: 8, example: 'Vamsi@12345', description: 'Saved ONLY when creating a new account (never overwrites an existing account password)' },
                  createNew: { type: 'boolean', default: false, description: 'Set true to create an additional account (up to 5 per phone)' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Existing user logged in (isNewUser: false), multi-account picker (accountSelectionRequired: true), or unregistered phone with no username (isNewUser: true, no tokens)',
            content: {
              'application/json': {
                example: { success: true, isNewUser: false, phoneVerified: true, user: { id: 'uuid', username: 'vamsireddy' }, sessionId: 'uuid', accessToken: 'jwt...', refreshToken: 'jwt...' },
              },
            },
          },
          '201': {
            description: 'New account created & logged in (isNewUser: true)',
            content: {
              'application/json': {
                example: { success: true, isNewUser: true, phoneVerified: true, user: { id: 'uuid', username: 'vamsireddy' }, sessionId: 'uuid', accessToken: 'jwt...', refreshToken: 'jwt...' },
              },
            },
          },
        },
      },
    },
    '/api/auth/register': {
      post: {
        tags: ['Authentication'],
        summary: 'Register new user (requires real-time verification via otp, verificationToken from /otp/verify, or firebaseIdToken)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['username', 'password'],
                properties: {
                  name: { type: 'string', example: 'Vamsi Reddy' },
                  username: { type: 'string', example: 'vamsireddy' },
                  email: { type: 'string', format: 'email', example: 'vamsi@example.com' },
                  phone: { type: 'string', example: '+918309470360' },
                  password: { type: 'string', minLength: 8, example: 'Vamsi@12345' },
                  confirmPassword: { type: 'string', minLength: 8, example: 'Vamsi@12345' },
                  otp: { type: 'string', example: '482910', description: '6-digit email OTP from POST /api/auth/otp/send' },
                  verificationToken: { type: 'string', description: 'Token returned by POST /api/auth/otp/verify (alternative to otp)' },
                  firebaseIdToken: { type: 'string', description: 'Firebase Phone Auth ID token for real-time SMS signup (alternative to otp/verificationToken)' },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created' } },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Authentication'],
        summary: 'Login with username, email, or mobile + rememberMe (returns accountSelectionRequired if 2+ accounts match, or 2FA challenge if enabled)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['identifier', 'password'],
                properties: {
                  identifier: { type: 'string', example: 'vamsireddy' },
                  password: { type: 'string', example: 'Vamsi@12345' },
                  rememberMe: { type: 'boolean', example: true },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/auth/login/select-account': {
      post: {
        tags: ['Authentication'],
        'x-new': true,
        summary: 'Complete multi-account login by selecting a specific userId using selectionToken',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['selectionToken', 'userId'],
                properties: {
                  selectionToken: { type: 'string' },
                  userId: { type: 'string', format: 'uuid' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/auth/login/2fa/verify': {
      post: {
        tags: ['Authentication'],
        'x-new': true,
        summary: 'Complete 2FA login challenge using challengeToken + 6-digit OTP code',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['challengeToken', 'code'],
                properties: {
                  challengeToken: { type: 'string' },
                  code: { type: 'string', example: '123456' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/auth/2fa/recovery-codes': { post: { tags: ['Authentication'], 'x-new': true, summary: 'Generate 8 one-time 2FA backup recovery codes', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } } },
    '/api/auth/refresh': {
      post: {
        tags: ['Authentication'],
        summary: 'Rotate refresh token & issue new access token',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['refreshToken'],
                properties: { refreshToken: { type: 'string' } },
              },
            },
          },
        },
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/auth/logout': { post: { tags: ['Authentication'], summary: 'Revoke current refresh token', responses: { '200': { description: 'OK' } } } },
    '/api/auth/forgot-password': {
      post: {
        tags: ['Authentication'],
        summary: 'Send password reset code (respects entered email/phone or verified contact; 45s cooldown; constant-time async SMTP)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['identifier'],
                properties: { identifier: { type: 'string', example: 'vamsireddy' } },
              },
            },
          },
        },
        responses: { '200': { description: 'Sent' }, '429': { description: 'OTP Cooldown' } },
      },
    },
    '/api/auth/reset-password': {
      post: {
        tags: ['Authentication'],
        summary: 'Reset password using OTP, verificationToken, or firebaseIdToken (multi-account userId supported; rejects same password)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['identifier', 'newPassword'],
                properties: {
                  identifier: { type: 'string' },
                  userId: { type: 'string', format: 'uuid', description: 'Required when 2+ accounts share this email/phone' },
                  code: { type: 'string', example: '123456' },
                  verificationToken: { type: 'string' },
                  firebaseIdToken: { type: 'string', description: 'Optional Firebase phone auth token for phone-only reset' },
                  newPassword: { type: 'string', example: 'NewPass@12345' },
                  confirmPassword: { type: 'string', example: 'NewPass@12345' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Reset' } },
      },
    },
    '/api/auth/change-password': { post: { tags: ['Authentication'], summary: 'Change password (authenticated)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Updated' } } } },
    '/api/auth/sessions': {
      get: { tags: ['Authentication'], summary: 'List active devices/sessions ("Where you\'re logged in")', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      delete: { tags: ['Authentication'], summary: 'Sign out all other sessions', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/auth/sessions/{sessionId}': {
      delete: { tags: ['Authentication'], summary: 'Revoke a specific device session', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },

    // Profile, Security & Settings (Mobile + Web)
    '/api/users/me': {
      get: {
        tags: ['Profile & Settings'],
        summary: 'Get Personal Information (includes accountStatus & deletionScheduledAt ISO timestamp or null)',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                example: {
                  success: true,
                  user: { id: 'uuid', username: 'vamsireddy', name: 'Vamsi Reddy', email: 'vamsi@infliq.in', phone: '+918309470360', isPrivate: false, accountType: 'personal', accountStatus: 'active', deletionScheduledAt: null },
                },
              },
            },
          },
        },
      },
      patch: { tags: ['Profile & Settings'], summary: 'Update Personal Information (syncs Redis user:summary)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/users/{id}': { get: { tags: ['Profile & Settings'], summary: 'Get public user profile', responses: { '200': { description: 'OK' } } } },
    '/api/users/me/security': {
      get: { tags: ['Authentication'], summary: 'Get 2FA, login alerts, recovery contacts & active sessions', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      patch: { tags: ['Authentication'], summary: 'Toggle 2FA or login alerts', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/users/me/preferences': { get: { tags: ['Profile & Settings'], summary: 'Get Notification, Language & Accessibility preferences', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/users/me/preferences/notifications': { patch: { tags: ['Profile & Settings'], summary: 'Update Notification Preferences (7 toggles)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/users/me/preferences/language': { patch: { tags: ['Profile & Settings'], summary: 'Update App Language', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/users/me/preferences/accessibility': {
      patch: {
        tags: ['Profile & Settings'],
        summary: 'Update Accessibility toggles & textSize (small|medium|large|xlarge)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  increaseContrast: { type: 'boolean', example: false },
                  reduceMotion: { type: 'boolean', example: false },
                  autoplayVideos: { type: 'boolean', example: true },
                  showCaptions: { type: 'boolean', example: true },
                  imageDescriptions: { type: 'boolean', example: false },
                  textSize: { type: 'string', enum: ['small', 'medium', 'large', 'xlarge'], example: 'medium' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/users/me/verification-request': {
      get: { tags: ['Profile & Settings'], summary: 'Get verification badge eligibility & request status', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      post: { tags: ['Profile & Settings'], summary: 'Submit Verified badge application', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } },
    },
    '/api/users/me/account-type': { patch: { tags: ['Profile & Settings'], summary: 'Switch account type (personal | creator | business)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/users/me/data-export': {
      post: {
        tags: ['Profile & Settings'],
        summary: 'Request "Download your information" export',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: false,
          content: { 'application/json': { schema: { type: 'object', properties: { format: { type: 'string', enum: ['json', 'html'], default: 'json' } } } } },
        },
        responses: { '202': { description: 'Queued' } },
      },
      get: {
        tags: ['Profile & Settings'],
        summary: 'List data export requests (status: queued|processing|ready|failed; download_url present when ready)',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                example: {
                  success: true,
                  exports: [{ id: 'uuid', user_id: 'uuid', format: 'json', status: 'ready', download_url: 'https://d3i9ihlcl2p2ds.cloudfront.net/exports/archive.zip', expires_at: '2027-01-06T07:00:00Z', processed_at: '2026-12-30T07:05:00Z', created_at: '2026-12-30T07:00:00Z' }],
                },
              },
            },
          },
        },
      },
    },
    '/api/users/me/deactivate': { post: { tags: ['Profile & Settings'], summary: 'Temporarily deactivate account', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Deactivated' } } } },
    '/api/users/me/delete-request': {
      post: { tags: ['Profile & Settings'], summary: 'Schedule permanent account deletion (30-day grace)', security: [{ bearerAuth: [] }], responses: { '202': { description: 'Scheduled' } } },
      delete: { tags: ['Profile & Settings'], 'x-new': true, summary: 'Cancel scheduled account deletion', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Cancelled' } } },
    },
    '/api/users': {
      get: {
        tags: ['Profile & Settings'],
        'x-new': true,
        summary: 'Get all active users (paginated: ?limit=25&offset=0&q=&excludeSelf=true)',
        parameters: [
          { name: 'limit', in: 'query', schema: { type: 'integer', example: 25 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', example: 0 } },
          { name: 'q', in: 'query', schema: { type: 'string' } },
          { name: 'excludeSelf', in: 'query', schema: { type: 'boolean', example: true } },
        ],
        responses: { '200': { description: 'OK — { total, count, users }' } },
      },
    },
    '/api/users/search': { get: { tags: ['Profile & Settings'], 'x-new': true, summary: 'Search active users by username or name (?q=...)', responses: { '200': { description: 'OK' } } } },
    '/api/users/by-username/{username}': { get: { tags: ['Profile & Settings'], 'x-new': true, summary: 'Get public user profile by @username', responses: { '200': { description: 'OK' }, '404': { description: 'Not found' } } } },
    '/api/users/{id}/tagged-posts': { get: { tags: ['Profile & Settings'], 'x-new': true, summary: 'List posts where a user is tagged', responses: { '200': { description: 'OK' } } } },
    '/api/users/{id}/highlights': { get: { tags: ['Posts, Stories & Media'], 'x-new': true, summary: 'List Story Highlights for a user profile', responses: { '200': { description: 'OK' } } } },
    '/api/users/me/time-spent': {
      get: { tags: ['Profile & Settings'], 'x-new': true, summary: 'Get daily & average app time spent', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      post: {
        tags: ['Profile & Settings'],
        'x-new': true,
        summary: 'Log app usage seconds for today (daily total clamped <= 86400s)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['seconds'],
                properties: {
                  seconds: { type: 'integer', minimum: 1, maximum: 86400, example: 120 },
                  day: { type: 'string', format: 'date', example: '2026-12-30', description: 'Optional local date YYYY-MM-DD (within +/-1.5d of UTC)' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/users/me/preferences/data-saver': {
      patch: {
        tags: ['Profile & Settings'],
        'x-new': true,
        summary: 'Toggle Data Saver preference',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['dataSaver'], properties: { dataSaver: { type: 'boolean', example: true } } } } },
        },
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/users/me/security/emails': { get: { tags: ['Authentication'], 'x-new': true, summary: 'List recent security emails sent to account', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/users/me/verification-visibility': {
      patch: {
        tags: ['Profile & Settings'],
        'x-new': true,
        summary: 'Toggle Verified badge visibility on profile (requires isVerified: true)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['showVerifiedBadge'], properties: { showVerifiedBadge: { type: 'boolean', example: true } } } } },
        },
        responses: { '200': { description: 'OK' }, '403': { description: 'NOT_VERIFIED' } },
      },
    },
    '/api/support/tickets': {
      post: { tags: ['Profile & Settings'], 'x-new': true, summary: 'Create a Support / Report a Problem ticket', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } },
      get: { tags: ['Profile & Settings'], 'x-new': true, summary: 'List my support tickets', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/support/tickets/{id}': { get: { tags: ['Profile & Settings'], 'x-new': true, summary: 'Get support ticket detail', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },

    // Social Graph Service (Service #2 — Mobile + Web Figma aligned)
    '/api/social/follow/{targetUserId}': {
      post: { tags: ['Social Graph & Communities'], summary: 'Follow user', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      delete: { tags: ['Social Graph & Communities'], summary: 'Unfollow user', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/social/followers/{userId}': { get: { tags: ['Social Graph & Communities'], summary: 'List followers (Redis MGET hydrated)', responses: { '200': { description: 'OK' } } } },
    '/api/social/following/{userId}': { get: { tags: ['Social Graph & Communities'], summary: 'Following List (Redis MGET hydrated)', responses: { '200': { description: 'OK' } } } },
    '/api/social/stats/{userId}': { get: { tags: ['Social Graph & Communities'], summary: 'Follower & following counts', responses: { '200': { description: 'OK' } } } },
    '/api/social/requests/{targetUserId}': {
      post: { tags: ['Social Graph & Communities'], summary: 'Send follow/friend request', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } },
      delete: { tags: ['Social Graph & Communities'], 'x-new': true, summary: 'Cancel outgoing pending follow/friend request', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Cancelled' } } },
    },
    '/api/social/requests/new': { get: { tags: ['Social Graph & Communities'], 'x-new': true, summary: 'List new pending incoming friend/follow requests + count', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK — { count, requests }' } } } },
    '/api/social/requests/incoming': { get: { tags: ['Social Graph & Communities'], summary: 'List incoming follow/friend requests', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/social/requests/outgoing': {
      get: {
        tags: ['Social Graph & Communities'],
        summary: 'List outgoing pending follow requests (cancel via DELETE /api/social/requests/{targetUserId} using recipient_id)',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                example: {
                  success: true,
                  count: 1,
                  requests: [{ id: 'uuid', requester_id: 'my-uuid', recipient_id: 'target-uuid', status: 'pending', created_at: '2026-12-30T07:00:00Z', recipient: { id: 'target-uuid', username: 'alex', name: 'Alex', avatar: null, isVerified: false } }],
                },
              },
            },
          },
        },
      },
    },
    '/api/social/requests/{requestId}/accept': { post: { tags: ['Social Graph & Communities'], summary: 'Accept follow/friend request', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/social/requests/{requestId}/reject': { post: { tags: ['Social Graph & Communities'], summary: 'Reject follow/friend request', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/social/privacy': {
      get: { tags: ['Social Graph & Communities'], summary: 'Get Friends & Social privacy settings', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      patch: {
        tags: ['Social Graph & Communities'],
        summary: 'Update Friends & Social privacy settings (whoCanTag/whoCanComment/whoCanMessage: everyone|followers|none; alias following->followers accepted)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  privateAccount: { type: 'boolean', example: false },
                  showActivityStatus: { type: 'boolean', example: true },
                  connectContacts: { type: 'boolean', example: false },
                  whoCanMessage: { type: 'string', enum: ['everyone', 'followers', 'none'], example: 'everyone' },
                  whoCanComment: { type: 'string', enum: ['everyone', 'followers', 'none'], example: 'everyone' },
                  whoCanTag: { type: 'string', enum: ['everyone', 'followers', 'none'], example: 'followers' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'OK' }, '503': { description: 'PRIVACY_UPDATE_FAILED: privateAccount could not be changed and nothing was saved. Try again.' } },
      },
    },
    '/api/social/communities': {
      post: {
        tags: ['Social Graph & Communities'],
        summary: 'Create community/group',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string', minLength: 2, maxLength: 120, example: 'Hyderabad Creators' },
                  description: { type: 'string', maxLength: 1000, example: 'Local photographers, filmmakers and designers in Hyderabad.' },
                  category: { type: 'string', minLength: 2, maxLength: 60, default: 'General', example: 'Photography' },
                  coverUrl: { type: 'string', format: 'uri', nullable: true, example: 'https://d3i9ihlcl2p2ds.cloudfront.net/uploads/cover.jpg' },
                  iconUrl: { type: 'string', format: 'uri', nullable: true, example: 'https://d3i9ihlcl2p2ds.cloudfront.net/uploads/icon.png' },
                  iconColor: { type: 'string', pattern: '^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$', nullable: true, example: '#7C3AED' },
                  countryCode: { type: 'string', minLength: 2, maxLength: 2, nullable: true, example: 'IN' },
                  location: { type: 'string', maxLength: 120, nullable: true, example: 'Hyderabad, India' },
                  isPrivate: { type: 'boolean', default: false },
                  isNsfw: { type: 'boolean', default: false },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Community created',
            content: {
              'application/json': {
                example: {
                  success: true,
                  community: {
                    id: '7d1f6f52-2c25-44c0-9d8c-22c46d4c77f1',
                    creator_id: 'e1acfd6a-374e-4915-9aa7-bc0d17e148ca',
                    name: 'Hyderabad Creators',
                    slug: 'hyderabad-creators-a1b2c3',
                    description: 'Local photographers, filmmakers and designers in Hyderabad.',
                    category: 'Photography',
                    cover_url: 'https://d3i9ihlcl2p2ds.cloudfront.net/uploads/cover.jpg',
                    icon_url: 'https://d3i9ihlcl2p2ds.cloudfront.net/uploads/icon.png',
                    icon_color: '#7C3AED',
                    country_code: 'IN',
                    location: 'Hyderabad, India',
                    is_nsfw: false,
                    is_private: false,
                    members_count: 1,
                    iconUrl: 'https://d3i9ihlcl2p2ds.cloudfront.net/uploads/icon.png',
                    iconColor: '#7C3AED',
                    coverUrl: 'https://d3i9ihlcl2p2ds.cloudfront.net/uploads/cover.jpg',
                    countryCode: 'IN',
                    membersCount: 1,
                    memberPreview: [{ id: 'e1acfd6a-374e-4915-9aa7-bc0d17e148ca', username: 'vamsireddy', name: 'Vamsi Reddy', avatar: null }],
                    moreMembersCount: 0,
                    isMember: true,
                    isBookmarked: false,
                    role: 'owner',
                    joinStatus: 'joined',
                  },
                },
              },
            },
          },
          '400': { description: 'Validation error (e.g. blank name, invalid hex iconColor or countryCode)' },
        },
      },
      get: {
        tags: ['Social Graph & Communities'],
        summary: 'List/discover communities with filters, sorting, paging, and card preview data (optionalAuth)',
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Search name or description (% and _ are escaped)' },
          { name: 'category', in: 'query', schema: { type: 'string' }, description: 'Filter by category (case-insensitive)' },
          { name: 'country', in: 'query', schema: { type: 'string', minLength: 2, maxLength: 2 }, description: 'Filter by 2-letter ISO country code (e.g. IN, US, GB)' },
          { name: 'location', in: 'query', schema: { type: 'string' }, description: 'Filter by location text (case-insensitive substring)' },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['popular', 'newest', 'name'], default: 'popular' }, description: 'Sort order' },
          { name: 'createdFrom', in: 'query', schema: { type: 'string', format: 'date-time' }, description: 'Filter communities created on or after this ISO date' },
          { name: 'createdTo', in: 'query', schema: { type: 'string', format: 'date-time' }, description: 'Filter communities created on or before this ISO date' },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0, default: 0 } },
        ],
        responses: {
          '200': {
            description: 'Paginated communities with hydrated card previews and viewer state',
            content: {
              'application/json': {
                example: {
                  success: true,
                  communities: [
                    {
                      id: '7d1f6f52-2c25-44c0-9d8c-22c46d4c77f1',
                      creator_id: 'e1acfd6a-374e-4915-9aa7-bc0d17e148ca',
                      name: 'Hyderabad Creators',
                      slug: 'hyderabad-creators-a1b2c3',
                      description: 'Local photographers, filmmakers and designers in Hyderabad.',
                      category: 'Photography',
                      iconUrl: 'https://d3i9ihlcl2p2ds.cloudfront.net/uploads/icon.png',
                      iconColor: '#7C3AED',
                      coverUrl: 'https://d3i9ihlcl2p2ds.cloudfront.net/uploads/cover.jpg',
                      countryCode: 'IN',
                      location: 'Hyderabad, India',
                      membersCount: 21,
                      memberPreview: [
                        { id: 'u1', username: 'vamsireddy', name: 'Vamsi Reddy', avatar: null },
                        { id: 'u2', username: 'satish', name: 'Satish', avatar: null },
                        { id: 'u3', username: 'naresh', name: 'Naresh', avatar: null },
                      ],
                      moreMembersCount: 18,
                      isMember: false,
                      isBookmarked: false,
                      role: null,
                      joinStatus: 'none',
                    },
                  ],
                  total: 1,
                  hasMore: false,
                  limit: 25,
                  offset: 0,
                },
              },
            },
          },
        },
      },
    },
    '/api/social/communities/filters': {
      get: {
        tags: ['Social Graph & Communities'],
        'x-new': true,
        summary: 'List countries and categories currently in use with community counts',
        responses: {
          '200': {
            description: 'Available community filter facets',
            content: {
              'application/json': {
                example: {
                  success: true,
                  countries: [
                    { code: 'IN', count: 12 },
                    { code: 'US', count: 5 },
                  ],
                  categories: [
                    { name: 'Photography', count: 8 },
                    { name: 'General', count: 9 },
                  ],
                },
              },
            },
          },
        },
      },
    },
    '/api/social/communities/mine': {
      get: {
        tags: ['Social Graph & Communities'],
        summary: 'List joined communities with hydrated card data',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Joined communities',
            content: {
              'application/json': {
                example: {
                  success: true,
                  communities: [
                    {
                      id: '7d1f6f52-2c25-44c0-9d8c-22c46d4c77f1',
                      name: 'Hyderabad Creators',
                      iconUrl: null,
                      iconColor: '#7C3AED',
                      coverUrl: null,
                      countryCode: 'IN',
                      location: 'Hyderabad, India',
                      membersCount: 21,
                      memberPreview: [{ id: 'u1', username: 'vamsireddy', name: 'Vamsi Reddy', avatar: null }],
                      moreMembersCount: 20,
                      isMember: true,
                      isBookmarked: false,
                      role: 'owner',
                      joinStatus: 'joined',
                    },
                  ],
                },
              },
            },
          },
        },
      },
    },
    '/api/social/communities/bookmarked': {
      get: {
        tags: ['Social Graph & Communities'],
        summary: 'List bookmarked / favorite communities with hydrated card data',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'Bookmarked communities',
            content: {
              'application/json': {
                example: {
                  success: true,
                  communities: [
                    {
                      id: '7d1f6f52-2c25-44c0-9d8c-22c46d4c77f1',
                      name: 'Hyderabad Creators',
                      iconUrl: null,
                      iconColor: '#7C3AED',
                      coverUrl: null,
                      countryCode: 'IN',
                      location: 'Hyderabad, India',
                      membersCount: 21,
                      memberPreview: [{ id: 'u1', username: 'vamsireddy', name: 'Vamsi Reddy', avatar: null }],
                      moreMembersCount: 20,
                      isMember: false,
                      isBookmarked: true,
                      role: null,
                      joinStatus: 'none',
                    },
                  ],
                },
              },
            },
          },
        },
      },
    },
    '/api/social/communities/{id}': {
      get: {
        tags: ['Social Graph & Communities'],
        summary: 'Get community details with hydrated card data (optionalAuth)',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': {
            description: 'Community detail',
            content: {
              'application/json': {
                example: {
                  success: true,
                  community: {
                    id: '7d1f6f52-2c25-44c0-9d8c-22c46d4c77f1',
                    creator_id: 'e1acfd6a-374e-4915-9aa7-bc0d17e148ca',
                    name: 'Hyderabad Creators',
                    iconUrl: null,
                    iconColor: '#7C3AED',
                    coverUrl: null,
                    countryCode: 'IN',
                    location: 'Hyderabad, India',
                    membersCount: 21,
                    memberPreview: [{ id: 'u1', username: 'vamsireddy', name: 'Vamsi Reddy', avatar: null }],
                    moreMembersCount: 20,
                    isMember: true,
                    isBookmarked: false,
                    role: 'owner',
                    joinStatus: 'joined',
                  },
                },
              },
            },
          },
          '404': { description: 'Community not found' },
        },
      },
      patch: {
        tags: ['Social Graph & Communities'],
        summary: 'Update community details (owner only)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  name: { type: 'string', minLength: 2, maxLength: 120 },
                  description: { type: 'string', maxLength: 1000 },
                  category: { type: 'string', minLength: 2, maxLength: 60 },
                  coverUrl: { type: 'string', format: 'uri', nullable: true },
                  iconUrl: { type: 'string', format: 'uri', nullable: true },
                  iconColor: { type: 'string', pattern: '^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$', nullable: true },
                  countryCode: { type: 'string', minLength: 2, maxLength: 2, nullable: true },
                  location: { type: 'string', maxLength: 120, nullable: true },
                  isPrivate: { type: 'boolean' },
                  isNsfw: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Updated community (hydrated)' },
          '403': { description: 'Only community owner can edit this community' },
          '404': { description: 'Community not found' },
        },
      },
      delete: {
        tags: ['Social Graph & Communities'],
        summary: 'Delete a community (owner only)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Deleted', content: { 'application/json': { example: { success: true, deleted: true } } } },
          '403': { description: 'Only community owner can delete this community' },
          '404': { description: 'Community not found' },
        },
      },
    },
    '/api/social/communities/{id}/bookmark': {
      post: {
        tags: ['Social Graph & Communities'],
        summary: 'Bookmark / heart a community',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '201': { description: 'Bookmarked', content: { 'application/json': { example: { success: true, bookmarked: true, communityId: '7d1f6f52-2c25-44c0-9d8c-22c46d4c77f1' } } } },
          '404': { description: 'Community not found' },
        },
      },
      delete: {
        tags: ['Social Graph & Communities'],
        summary: 'Remove community bookmark',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Removed', content: { 'application/json': { example: { success: true, bookmarked: false, communityId: '7d1f6f52-2c25-44c0-9d8c-22c46d4c77f1' } } } },
        },
      },
    },
    '/api/social/communities/{id}/requests': {
      post: {
        tags: ['Social Graph & Communities'],
        summary: 'Request to join a private community (409 if already member, 400 if public)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '201': {
            description: 'Join request created',
            content: {
              'application/json': {
                example: {
                  success: true,
                  request: {
                    id: '9e8c3f11-8b4d-4d91-9b30-112233445566',
                    community_id: '7d1f6f52-2c25-44c0-9d8c-22c46d4c77f1',
                    user_id: 'e1acfd6a-374e-4915-9aa7-bc0d17e148ca',
                    status: 'pending',
                  },
                },
              },
            },
          },
          '400': { description: 'Public community — use POST /join instead' },
          '409': { description: 'Already a member' },
        },
      },
      get: {
        tags: ['Social Graph & Communities'],
        summary: 'List pending join requests (owner/admin/moderator)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': {
            description: 'Pending join requests',
            content: {
              'application/json': {
                example: {
                  success: true,
                  requests: [
                    {
                      id: '9e8c3f11-8b4d-4d91-9b30-112233445566',
                      community_id: '7d1f6f52-2c25-44c0-9d8c-22c46d4c77f1',
                      user_id: 'u2',
                      status: 'pending',
                      user: { id: 'u2', username: 'satish', name: 'Satish', avatar: null },
                    },
                  ],
                },
              },
            },
          },
          '403': { description: 'Moderator or owner access required' },
        },
      },
    },
    '/api/social/communities/{id}/requests/me': {
      delete: {
        tags: ['Social Graph & Communities'],
        'x-new': true,
        summary: 'Cancel my own pending join request for a private community',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Cancelled', content: { 'application/json': { example: { success: true, cancelled: true, communityId: '7d1f6f52-2c25-44c0-9d8c-22c46d4c77f1' } } } },
          '404': { description: 'Community or pending join request not found' },
        },
      },
    },
    '/api/social/communities/{id}/requests/{reqId}/approve': {
      post: {
        tags: ['Social Graph & Communities'],
        summary: 'Approve a private community join request (owner/admin/moderator)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          { name: 'reqId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': { description: 'Approved', content: { 'application/json': { example: { success: true, approved: true, userId: 'u2', membersCount: 22 } } } },
          '403': { description: 'Moderator or owner access required' },
          '404': { description: 'Pending join request not found' },
        },
      },
    },
    '/api/social/communities/{id}/requests/{reqId}/reject': {
      post: {
        tags: ['Social Graph & Communities'],
        'x-new': true,
        summary: 'Reject a private community join request (owner/admin/moderator)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          { name: 'reqId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': { description: 'Rejected', content: { 'application/json': { example: { success: true, rejected: true, requestId: '9e8c3f11-8b4d-4d91-9b30-112233445566', userId: 'u2' } } } },
          '403': { description: 'Moderator or owner access required' },
          '404': { description: 'Pending join request not found' },
        },
      },
    },
    '/api/social/communities/{id}/members/{userId}/role': {
      patch: {
        tags: ['Social Graph & Communities'],
        summary: 'Update community member role (owner only)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          { name: 'userId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['role'], properties: { role: { type: 'string', enum: ['member', 'moderator', 'admin'], example: 'moderator' } } } } },
        },
        responses: {
          '200': { description: 'Updated', content: { 'application/json': { example: { success: true, userId: 'u2', role: 'moderator' } } } },
          '400': { description: 'Cannot change community owner role' },
          '403': { description: 'Only community owner can change member roles' },
          '404': { description: 'Community or member not found' },
        },
      },
    },
    '/api/social/communities/{id}/members/{userId}': {
      delete: {
        tags: ['Social Graph & Communities'],
        summary: 'Remove/kick a community member (owner/admin/moderator; cannot remove owner)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          { name: 'userId', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': { description: 'Removed', content: { 'application/json': { example: { success: true, removed: true, userId: 'u2', membersCount: 20 } } } },
          '400': { description: 'Cannot remove community owner' },
          '403': { description: 'Moderator or owner access required' },
        },
      },
    },
    '/api/social/close-friends': { get: { tags: ['Social Graph & Communities'], 'x-new': true, summary: 'List Close Friends', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/social/close-friends/{targetUserId}': {
      post: { tags: ['Social Graph & Communities'], 'x-new': true, summary: 'Add user to Close Friends', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Added' } } },
      delete: { tags: ['Social Graph & Communities'], 'x-new': true, summary: 'Remove user from Close Friends', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Removed' } } },
    },
    '/api/social/restricted': { get: { tags: ['Social Graph & Communities'], 'x-new': true, summary: 'List Restricted Accounts', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/social/restrict/{targetUserId}': {
      post: { tags: ['Social Graph & Communities'], 'x-new': true, summary: 'Restrict a user account', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Restricted' } } },
      delete: { tags: ['Social Graph & Communities'], 'x-new': true, summary: 'Unrestrict a user account', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Unrestricted' } } },
    },
    '/api/social/suggestions': { get: { tags: ['Social Graph & Communities'], 'x-new': true, summary: 'Get suggested / popular creators to follow', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/social/communities/{id}/join': {
      post: {
        tags: ['Social Graph & Communities'],
        summary: 'Join a public community (idempotent; auto-approves any pending request)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Joined', content: { 'application/json': { example: { success: true, joined: true, communityId: '7d1f6f52-2c25-44c0-9d8c-22c46d4c77f1', membersCount: 22 } } } },
          '403': { description: 'Private community — request approval instead' },
          '404': { description: 'Community not found' },
        },
      },
    },
    '/api/social/communities/{id}/leave': {
      delete: {
        tags: ['Social Graph & Communities'],
        summary: 'Leave a community (owner cannot leave)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }],
        responses: {
          '200': { description: 'Left', content: { 'application/json': { example: { success: true, joined: false, communityId: '7d1f6f52-2c25-44c0-9d8c-22c46d4c77f1', membersCount: 21 } } } },
          '400': { description: 'Community owner cannot leave' },
          '404': { description: 'Community not found' },
        },
      },
    },
    '/api/social/communities/{id}/members': {
      get: {
        tags: ['Social Graph & Communities'],
        summary: 'List community members (Redis MGET hydrated; hidden for non-members of private communities)',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0, default: 0 } },
        ],
        responses: {
          '200': {
            description: 'Community members',
            content: {
              'application/json': {
                example: {
                  success: true,
                  members: [
                    { role: 'owner', joinedAt: '2026-12-30T10:00:00.000Z', user: { id: 'u1', username: 'vamsireddy', name: 'Vamsi Reddy', avatar: null } },
                  ],
                },
              },
            },
          },
          '403': { description: 'Private community members are hidden to non-members' },
          '404': { description: 'Community not found' },
        },
      },
    },
    '/api/social/block/{targetUserId}': {
      post: { tags: ['Social Graph & Communities'], summary: 'Block a user', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Blocked' } } },
      delete: { tags: ['Social Graph & Communities'], summary: 'Unblock a user', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Unblocked' } } },
    },
    '/api/social/blocked': { get: { tags: ['Social Graph & Communities'], summary: 'List blocked accounts', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/social/mute/{targetUserId}': {
      post: { tags: ['Social Graph & Communities'], summary: 'Mute a user', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Muted' } } },
      delete: { tags: ['Social Graph & Communities'], summary: 'Unmute a user', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Unmuted' } } },
    },
    '/api/social/muted': { get: { tags: ['Social Graph & Communities'], summary: 'List muted accounts', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },

    // Post & Media Service (Service #3 — Mobile + Web Figma aligned)
    '/api/media/presign': {
      post: {
        tags: ['Posts, Stories & Media'],
        summary: 'Get direct-to-S3 pre-signed upload URL (image or video)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['kind', 'mimeType', 'sizeBytes'],
                properties: {
                  kind: { type: 'string', enum: ['image', 'video'], example: 'image' },
                  mimeType: { type: 'string', example: 'image/jpeg' },
                  sizeBytes: { type: 'integer', example: 245000 },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/media/{mediaId}/complete': { post: { tags: ['Posts, Stories & Media'], summary: 'Notify upload complete & enqueue BullMQ worker', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Queued' } } } },
    '/api/media/{mediaId}': { get: { tags: ['Posts, Stories & Media'], summary: 'Get media processing status & CDN URLs', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/posts': {
      post: {
        tags: ['Posts, Stories & Media'],
        summary: 'Create post (post | short | story | vision | ghost_note | verified_voice)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  type: { type: 'string', enum: ['post', 'short', 'story', 'vision', 'ghost_note', 'verified_voice'], example: 'post' },
                  title: { type: 'string', maxLength: 200 },
                  caption: { type: 'string', example: 'Hello INFLIQ!' },
                  location: { type: 'string', maxLength: 140 },
                  visibility: { type: 'string', enum: ['public', 'followers', 'private'], example: 'public' },
                  mediaIds: { type: 'array', items: { type: 'string', format: 'uuid' }, example: [] },
                  taggedUserIds: { type: 'array', maxItems: 30, items: { type: 'string', format: 'uuid' }, description: 'Tagged user UUIDs' },
                  audioTrack: {
                    type: 'object',
                    nullable: true,
                    description: 'Attach music track (pass id from GET /api/media/audio-tracks + optional startSeconds/endSeconds; backend hydrates title, artist, audio_url)',
                    properties: {
                      id: { type: 'string', format: 'uuid' },
                      startSeconds: { type: 'number', example: 0 },
                      endSeconds: { type: 'number', example: 30 },
                      title: { type: 'string' },
                      artist: { type: 'string' },
                      audio_url: { type: 'string', format: 'uri' },
                    },
                  },
                  isAnonymous: { type: 'boolean', description: 'Applies to ghost_note only — defaults to true automatically for every ghost_note' },
                  hideLikeCount: { type: 'boolean', default: false },
                  hideShareCount: { type: 'boolean', default: false },
                  commentsDisabled: { type: 'boolean', default: false },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created' } },
      },
      get: { tags: ['Posts, Stories & Media'], summary: 'List posts with filters (type, feedChannel, communityId, authorId, category). Each post includes taggedUsers[] { id, username, name, avatar, isVerified }', description: 'Posts from private accounts are returned only to the author and accepted followers; send the access token when signed in. A page can hold fewer posts than limit: use hasMore, and move offset on by limit. The same rule applies to shorts, vision, ghost notes, hashtag, highlight, saved, liked and feed lists.', responses: { '200': { description: 'OK' } } },
    },
    '/api/posts/stories': { get: { tags: ['Posts, Stories & Media'], summary: 'List active 24h stories (own + following, sorted unseen-first with hasSeen)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/posts/stories/archive': { get: { tags: ['Posts, Stories & Media'], 'x-new': true, summary: 'List owner expired/archived stories (Story Archive)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/posts/highlights': {
      post: {
        tags: ['Posts, Stories & Media'],
        'x-new': true,
        summary: 'Create a Story Highlight',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['title', 'storyIds'],
                properties: {
                  title: { type: 'string', minLength: 1, maxLength: 80, example: 'Trips 2026' },
                  coverUrl: { type: 'string', format: 'uri', nullable: true },
                  storyIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string', format: 'uuid' } },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created' } },
      },
    },
    '/api/posts/highlights/{id}': {
      patch: {
        tags: ['Posts, Stories & Media'],
        'x-new': true,
        summary: 'Edit a Story Highlight',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  title: { type: 'string', minLength: 1, maxLength: 80 },
                  coverUrl: { type: 'string', format: 'uri', nullable: true },
                  storyIds: { type: 'array', maxItems: 50, items: { type: 'string', format: 'uuid' } },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated' } },
      },
      delete: { tags: ['Posts, Stories & Media'], 'x-new': true, summary: 'Delete a Story Highlight', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Deleted' } } },
    },
    '/api/posts/drafts': {
      get: { tags: ['Posts, Stories & Media'], 'x-new': true, summary: 'List saved post drafts, each with taggedUsers[] { id, username, name, avatar, isVerified }', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      post: {
        tags: ['Posts, Stories & Media'],
        'x-new': true,
        summary: 'Save a new post draft',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  type: { type: 'string', enum: ['post', 'short', 'story', 'vision', 'ghost_note', 'verified_voice'], example: 'post' },
                  feedChannel: { type: 'string', enum: ['general', 'verified', 'global_pulse', 'ghost_note'], example: 'general' },
                  title: { type: 'string', maxLength: 200 },
                  caption: { type: 'string', maxLength: 2200, example: 'Work in progress #infliq' },
                  category: { type: 'string', maxLength: 60 },
                  hashtags: { type: 'array', items: { type: 'string' } },
                  mediaIds: { type: 'array', items: { type: 'string', format: 'uuid' } },
                  location: { type: 'string', maxLength: 140 },
                  taggedUserIds: { type: 'array', items: { type: 'string', format: 'uuid' } },
                  audioTrack: {
                    type: 'object',
                    nullable: true,
                    properties: {
                      id: { type: 'string', format: 'uuid' },
                      startSeconds: { type: 'number', example: 0 },
                      endSeconds: { type: 'number', example: 30 },
                    },
                  },
                  visibility: { type: 'string', enum: ['public', 'followers', 'private'], example: 'public' },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created' } },
      },
    },
    '/api/posts/drafts/{id}': {
      patch: {
        tags: ['Posts, Stories & Media'],
        'x-new': true,
        summary: 'Edit or publish a post draft (pass publish: true to publish)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  title: { type: 'string', maxLength: 200 },
                  caption: { type: 'string', maxLength: 2200 },
                  location: { type: 'string', maxLength: 140 },
                  mediaIds: { type: 'array', items: { type: 'string', format: 'uuid' } },
                  hashtags: { type: 'array', items: { type: 'string' } },
                  publish: { type: 'boolean', example: false },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated' } },
      },
      delete: { tags: ['Posts, Stories & Media'], 'x-new': true, summary: 'Delete a post draft', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Deleted' } } },
    },
    '/api/posts/scheduled': {
      get: { tags: ['Posts, Stories & Media'], 'x-new': true, summary: 'List scheduled posts', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      post: {
        tags: ['Posts, Stories & Media'],
        'x-new': true,
        summary: 'Create a scheduled post (requires future ISO scheduledFor; scheduledAt alias also accepted)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['scheduledFor'],
                properties: {
                  scheduledFor: { type: 'string', format: 'date-time', example: '2026-12-31T12:00:00Z', description: 'Future ISO timestamp (scheduledAt alias also accepted)' },
                  type: { type: 'string', enum: ['post', 'short', 'story', 'vision', 'ghost_note', 'verified_voice'], example: 'post' },
                  title: { type: 'string', maxLength: 200 },
                  caption: { type: 'string', maxLength: 2200 },
                  category: { type: 'string', maxLength: 60 },
                  hashtags: { type: 'array', items: { type: 'string' } },
                  mediaIds: { type: 'array', items: { type: 'string', format: 'uuid' } },
                  location: { type: 'string', maxLength: 140 },
                  taggedUserIds: { type: 'array', items: { type: 'string', format: 'uuid' } },
                  audioTrack: {
                    type: 'object',
                    nullable: true,
                    properties: {
                      id: { type: 'string', format: 'uuid' },
                      startSeconds: { type: 'number', example: 0 },
                      endSeconds: { type: 'number', example: 30 },
                    },
                  },
                  visibility: { type: 'string', enum: ['public', 'followers', 'private'], example: 'public' },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created' } },
      },
    },
    '/api/posts/scheduled/{id}': { delete: { tags: ['Posts, Stories & Media'], 'x-new': true, summary: 'Cancel/delete a scheduled post', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Deleted' } } } },
    '/api/media/audio-tracks': { get: { tags: ['Posts, Stories & Media'], 'x-new': true, summary: 'Browse/search audio & music track catalog', responses: { '200': { description: 'OK' } } } },
    '/api/media/audio-tracks/trending': { get: { tags: ['Posts, Stories & Media'], 'x-new': true, summary: 'List trending audio tracks for Reels/Stories', responses: { '200': { description: 'OK' } } } },
    '/api/media/multipart/init': {
      post: {
        tags: ['Posts, Stories & Media'],
        'x-new': true,
        summary: 'Initialize chunked S3 multipart upload for long Vision videos (up to 4 GB / 30m-4h)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['mimeType', 'sizeBytes'],
                properties: {
                  mimeType: { type: 'string', example: 'video/mp4' },
                  sizeBytes: { type: 'integer', example: 1500000000 },
                  partSizeBytes: { type: 'integer', example: 10485760 },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Initialized (returns mediaId, uploadId, totalParts & presigned partUrls)' } },
      },
    },
    '/api/media/multipart/{mediaId}/part-url': {
      post: {
        tags: ['Posts, Stories & Media'],
        'x-new': true,
        summary: 'Get/refresh presigned S3 upload URL for a specific chunk partNumber (1..10000)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['partNumber'], properties: { partNumber: { type: 'integer', example: 51 } } } } },
        },
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/media/multipart/{mediaId}/complete': {
      post: {
        tags: ['Posts, Stories & Media'],
        'x-new': true,
        summary: 'Finalize multipart S3 upload & start HLS transcoding worker',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['parts'],
                properties: {
                  parts: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: { partNumber: { type: 'integer', example: 1 }, eTag: { type: 'string', example: '"etag-from-s3"' } },
                    },
                  },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Processing started' } },
      },
    },
    '/api/media/multipart/{mediaId}/abort': {
      post: { tags: ['Posts, Stories & Media'], 'x-new': true, summary: 'Abort an in-progress multipart video upload and clean up S3 parts', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Aborted' } } },
    },
    '/api/vision': {
      post: {
        tags: ['Posts, Stories & Media'],
        'x-new': true,
        summary: 'Publish a long-form Vision video (30m - 4h, supports chapters & custom thumbnail)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['title', 'mediaId'],
                properties: {
                  title: { type: 'string', example: 'Full 30-Min Documentary' },
                  description: { type: 'string', example: 'Behind the scenes #vision' },
                  mediaId: { type: 'string', format: 'uuid' },
                  thumbnailMediaId: { type: 'string', format: 'uuid' },
                  category: { type: 'string', example: 'Documentary' },
                  durationSeconds: { type: 'integer', example: 1800 },
                  chapters: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: { title: { type: 'string', example: 'Intro' }, startSeconds: { type: 'integer', example: 0 } },
                    },
                  },
                  visibility: { type: 'string', enum: ['public', 'followers', 'private'], example: 'public' },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Published' } },
      },
      get: {
        tags: ['Posts, Stories & Media'],
        'x-new': true,
        summary: 'List Vision long videos (?category=&hashtag=&authorId=&q=&sort=newest|most_viewed&limit=20&offset=0)',
        parameters: [
          { name: 'category', in: 'query', schema: { type: 'string' } },
          { name: 'hashtag', in: 'query', schema: { type: 'string' } },
          { name: 'q', in: 'query', schema: { type: 'string' } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['newest', 'most_viewed'] } },
        ],
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/vision/continue-watching': {
      get: { tags: ['Posts, Stories & Media'], 'x-new': true, summary: 'List authenticated user in-progress Vision videos with resume timestamps', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/vision/{id}': {
      get: { tags: ['Posts, Stories & Media'], 'x-new': true, summary: 'View single Vision long video (HLS/CDN playback URLs, chapters, watchProgress & relatedVideos)', responses: { '200': { description: 'OK' }, '403': { description: 'PRIVATE_ACCOUNT (includes author, for a Follow button), PRIVATE_COMMUNITY, FORBIDDEN or BLOCKED: the viewer may not see this post', content: { 'application/json': { example: { success: false, code: 'PRIVATE_ACCOUNT', error: 'This account is private', author: { id: '7d1f6f52-2c25-44c0-9d8c-22c46d4c77f1', username: 'qa_user', name: 'QA User', avatar: null } } } } }, '404': { description: 'Deleted, archived or expired' } } },
    },
    '/api/vision/{id}/progress': {
      post: {
        tags: ['Posts, Stories & Media'],
        'x-new': true,
        summary: 'Save viewer playback resume timestamp & record unique view (>=5s watched)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['positionSeconds'],
                properties: {
                  positionSeconds: { type: 'integer', example: 420 },
                  durationSeconds: { type: 'integer', example: 1800 },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Saved' } },
      },
    },
    '/api/events': {
      get: { tags: ['Feeds'], 'x-new': true, summary: 'Discover events (filter by ?city=&category=&q=&fromDate=)', responses: { '200': { description: 'OK' } } },
      post: {
        tags: ['Feeds'],
        'x-new': true,
        summary: 'Create an event',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['title', 'startsAt'],
                properties: {
                  title: { type: 'string', minLength: 2, maxLength: 200, example: 'Hyderabad Creators Meetup' },
                  description: { type: 'string', maxLength: 2000 },
                  category: { type: 'string', maxLength: 60, example: 'meetup' },
                  venue: { type: 'string', maxLength: 200, example: 'T-Hub' },
                  city: { type: 'string', maxLength: 120, example: 'Hyderabad' },
                  lat: { type: 'number', nullable: true },
                  lng: { type: 'number', nullable: true },
                  coverUrl: { type: 'string', format: 'uri', nullable: true },
                  startsAt: { type: 'string', format: 'date-time', example: '2026-12-31T18:00:00Z' },
                  endsAt: { type: 'string', format: 'date-time', nullable: true },
                  capacity: { type: 'integer', nullable: true, example: 100 },
                  priceMinor: { type: 'integer', minimum: 0, example: 0 },
                  currency: { type: 'string', example: 'INR' },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created' } },
      },
    },
    '/api/events/{id}': { get: { tags: ['Feeds'], 'x-new': true, summary: 'Get event detail + attendeesCount', responses: { '200': { description: 'OK' } } } },
    '/api/events/{id}/book': {
      post: { tags: ['Feeds'], 'x-new': true, summary: 'Book/RSVP to an event', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Booked' } } },
      delete: { tags: ['Feeds'], 'x-new': true, summary: 'Cancel event booking', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Cancelled' } } },
    },
    '/api/hashtags/trending': { get: { tags: ['Feeds'], 'x-new': true, summary: 'List trending hashtags with post counts', responses: { '200': { description: 'OK' } } } },
    '/api/hashtags/{tag}/posts': { get: { tags: ['Feeds'], 'x-new': true, summary: 'List posts for a specific hashtag', responses: { '200': { description: 'OK' } } } },
    '/api/hashtags/{tag}/follow': {
      post: { tags: ['Feeds'], 'x-new': true, summary: 'Follow a hashtag', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Following' } } },
      delete: { tags: ['Feeds'], 'x-new': true, summary: 'Unfollow a hashtag', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Unfollowed' } } },
    },
    '/api/analytics/overview': { get: { tags: ['Profile & Settings'], 'x-new': true, summary: 'Creator Insights overview (posts, stories, views, reach)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/analytics/posts/{postId}': { get: { tags: ['Profile & Settings'], 'x-new': true, summary: 'Per-post creator analytics (views, unique viewers)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/debates': {
      get: { tags: ['Feeds'], 'x-new': true, summary: 'List active debates & polls', responses: { '200': { description: 'OK' } } },
      post: {
        tags: ['Feeds'],
        'x-new': true,
        summary: 'Create a debate / poll (canonical field: topic; title alias also accepted)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['topic'],
                properties: {
                  topic: { type: 'string', minLength: 5, maxLength: 240, example: 'Should short-form video replace blogs?' },
                  description: { type: 'string', maxLength: 2000 },
                  category: { type: 'string', maxLength: 60, example: 'tech' },
                  options: { type: 'array', minItems: 2, maxItems: 4, uniqueItems: true, description: 'Must all be different (case and surrounding spaces ignored), otherwise 400 VALIDATION_ERROR', items: { type: 'string', maxLength: 100 }, example: ['Agree', 'Disagree'] },
                  closesAt: { type: 'string', format: 'date-time', nullable: true },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created' } },
      },
    },
    '/api/debates/{id}': { get: { tags: ['Feeds'], 'x-new': true, summary: 'Get debate details, poll vote counts & comments', responses: { '200': { description: 'OK' } } } },
    '/api/debates/{id}/vote': {
      post: {
        tags: ['Feeds'],
        'x-new': true,
        summary: 'Cast or update vote on a debate poll (0-based integer optionIndex; numeric optionId alias also accepted)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['optionIndex'], properties: { optionIndex: { type: 'integer', minimum: 0, example: 0 } } } } },
        },
        responses: { '200': { description: 'Voted' } },
      },
    },
    '/api/debates/{id}/comments': {
      post: {
        tags: ['Feeds'],
        'x-new': true,
        summary: 'Add a comment to a debate',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['body'],
                properties: {
                  body: { type: 'string', minLength: 1, maxLength: 1000, example: 'Great point!' },
                  side: { type: 'string', maxLength: 60, nullable: true, example: 'Agree' },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created' } },
      },
    },
    '/api/engagement/liked': { get: { tags: ['Engagement'], 'x-new': true, summary: 'List hydrated posts liked by the current user', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/engagement/posts/{postId}/repost': {
      post: { tags: ['Engagement'], 'x-new': true, summary: 'Repost a post or short', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Reposted' } } },
      delete: { tags: ['Engagement'], 'x-new': true, summary: 'Undo repost', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Unreposted' } } },
    },
    '/api/notifications/stream': { get: { tags: ['Notifications & Push'], 'x-new': true, summary: 'Real-time Server-Sent Events (SSE) stream for live unread badge counts', security: [{ bearerAuth: [] }], responses: { '200': { description: 'text/event-stream' } } } },
    '/api/posts/search': { get: { tags: ['Posts, Stories & Media'], 'x-new': true, summary: 'Search public posts by caption, title, hashtag, or location (?q=...)', responses: { '200': { description: 'OK' } } } },
    '/api/search': {
      get: {
        tags: ['Feeds'],
        'x-new': true,
        summary: 'Unified Global Search across users, posts & communities. Send the access token when signed in: private accounts and communities only appear to people allowed to see them',
        parameters: [
          { name: 'q', in: 'query', required: true, schema: { type: 'string', example: 'travel' } },
          { name: 'type', in: 'query', required: false, schema: { type: 'string', enum: ['all', 'users', 'posts', 'communities'] } },
          { name: 'limit', in: 'query', required: false, schema: { type: 'integer', default: 20, minimum: 1, maximum: 50 } },
        ],
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/posts/shorts': { get: { tags: ['Posts, Stories & Media'], summary: 'List short vertical videos', responses: { '200': { description: 'OK' } } } },
    '/api/posts/vision': { get: { tags: ['Posts, Stories & Media'], summary: 'List Vision long-form videos', responses: { '200': { description: 'OK' } } } },
    '/api/posts/ghost-notes': { get: { tags: ['Posts, Stories & Media'], summary: 'List Ghost Notes', responses: { '200': { description: 'OK' } } } },
    '/api/posts/archived': { get: { tags: ['Posts, Stories & Media'], summary: 'List archived posts (Tools -> Saved & archived)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/posts/{id}': {
      get: { tags: ['Posts, Stories & Media'], summary: 'Get post detail with media, author & taggedUsers', responses: { '200': { description: 'OK' }, '403': { description: 'PRIVATE_ACCOUNT (includes author, for a Follow button), PRIVATE_COMMUNITY, FORBIDDEN or BLOCKED: the viewer may not see this post', content: { 'application/json': { example: { success: false, code: 'PRIVATE_ACCOUNT', error: 'This account is private', author: { id: '7d1f6f52-2c25-44c0-9d8c-22c46d4c77f1', username: 'qa_user', name: 'QA User', avatar: null } } } } }, '404': { description: 'Deleted, archived or expired' } } },
      patch: {
        tags: ['Posts, Stories & Media'],
        summary: 'Edit post, toggle archive, or update engagement controls (hideLikeCount, hideShareCount, commentsDisabled)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  title: { type: 'string', maxLength: 200 },
                  caption: { type: 'string', maxLength: 2200 },
                  category: { type: 'string', maxLength: 60 },
                  hashtags: { type: 'array', items: { type: 'string' } },
                  taggedUserIds: { type: 'array', items: { type: 'string', format: 'uuid' } },
                  location: { type: 'string', maxLength: 140 },
                  visibility: { type: 'string', enum: ['public', 'followers', 'private'] },
                  isArchived: { type: 'boolean' },
                  hideLikeCount: { type: 'boolean', example: false },
                  hideShareCount: { type: 'boolean', example: false },
                  commentsDisabled: { type: 'boolean', example: false },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'OK' } },
      },
      delete: { tags: ['Posts, Stories & Media'], summary: 'Soft delete post', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/posts/{id}/view': { post: { tags: ['Posts, Stories & Media'], summary: 'Record unique view (Stories/Vision/Shorts/Posts) & return viewsCount + viewersCount', responses: { '200': { description: 'OK' } } } },
    '/api/posts/{id}/viewers': { get: { tags: ['Posts, Stories & Media'], summary: 'List unique viewers & count for a Story/Post (author-only for stories)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/engagement/stories/{storyId}/comments': {
      post: {
        tags: ['Posts, Stories & Media'],
        'x-new': true,
        summary: 'Add a comment/reply on an active 24h story',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['body'],
                properties: {
                  body: { type: 'string', example: 'Love this story!' },
                  parentId: { type: 'string', format: 'uuid' },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created' }, '404': { description: 'Story not found' }, '410': { description: 'Story expired' } },
      },
      get: {
        tags: ['Posts, Stories & Media'],
        'x-new': true,
        summary: 'List comments & totalComments count on a story',
        responses: { '200': { description: 'OK' }, '404': { description: 'Story not found' } },
      },
    },
    '/api/engagement/stories/{storyId}/comments/{commentId}': {
      delete: {
        tags: ['Posts, Stories & Media'],
        'x-new': true,
        summary: 'Delete a story comment (comment author or story owner)',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Deleted' }, '404': { description: 'Not found' } },
      },
    },

    // Notifications & Firebase Push (FCM)
    '/api/notifications': { get: { tags: ['Notifications & Push'], summary: 'List paginated notifications + unreadCount', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/notifications/unread-count': { get: { tags: ['Notifications & Push'], summary: 'Get unread notifications badge count', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/notifications/read-all': { patch: { tags: ['Notifications & Push'], summary: 'Mark all notifications as read', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/notifications/{id}/read': { patch: { tags: ['Notifications & Push'], summary: 'Mark a single notification as read', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/notifications/{id}': { delete: { tags: ['Notifications & Push'], summary: 'Delete a notification', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/notifications/devices': {
      post: {
        tags: ['Notifications & Push'],
        summary: 'Register Firebase FCM device token (android | ios | web)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['token'],
                properties: {
                  token: { type: 'string', example: 'fcm_device_token_here' },
                  platform: { type: 'string', enum: ['android', 'ios', 'web'], example: 'web' },
                  deviceName: { type: 'string', example: 'Chrome Desktop' },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Registered' } },
      },
      delete: { tags: ['Notifications & Push'], summary: 'Unregister Firebase FCM device token on logout', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Unregistered' } } },
    },
    '/api/notifications/test-push': { post: { tags: ['Notifications & Push'], summary: 'Send a test notification + Firebase FCM push to your own devices', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Sent' } } } },
    // Feed Service (Service #5 — Mobile + Web Figma aligned)
    '/api/feed/home': { get: { tags: ['Feeds'], summary: 'Personalized Home feed (Redis timeline + MGET)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/feed/verified': { get: { tags: ['Feeds'], summary: 'Verified tab feed (Redis cached)', responses: { '200': { description: 'OK' } } } },
    '/api/feed/global-pulse': { get: { tags: ['Feeds'], summary: 'Global Pulse tab feed (Redis cached)', responses: { '200': { description: 'OK' } } } },
    '/api/feed/ghost-notes': { get: { tags: ['Feeds'], summary: 'Ghost Note tab feed', responses: { '200': { description: 'OK' } } } },
    '/api/feed/explore': { get: { tags: ['Feeds'], summary: 'Explore feed (?tab=all|verified|ghost_note&category=...)', responses: { '200': { description: 'OK' } } } },
    '/api/feed/shorts': { get: { tags: ['Feeds'], summary: 'Shorts vertical feed', responses: { '200': { description: 'OK' } } } },
    '/api/feed/vision': { get: { tags: ['Feeds'], summary: 'Vision long-form video feed (?category=...)', responses: { '200': { description: 'OK' } } } },

    // Engagement Service (Service #6 — Mobile + Web Figma aligned)
    '/api/engagement/posts/{postId}/like': {
      post: { tags: ['Engagement'], summary: 'Like a post', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' }, '403': { description: 'PRIVATE_ACCOUNT, PRIVATE_COMMUNITY, FORBIDDEN or BLOCKED: the viewer may not see this post' }, '404': { description: 'Post not found' } } },
      delete: { tags: ['Engagement'], summary: 'Unlike a post', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/engagement/posts/{postId}/likes': { get: { tags: ['Engagement'], summary: 'List users who liked a post. Send the access token when signed in; private-account posts answer only the author and accepted followers', responses: { '200': { description: 'OK' }, '403': { description: 'PRIVATE_ACCOUNT, PRIVATE_COMMUNITY, FORBIDDEN or BLOCKED: the viewer may not see this post' }, '404': { description: 'Post not found' } } } },
    '/api/engagement/posts/{postId}/react': {
      post: {
        tags: ['Engagement'],
        summary: 'React to a post (like|love|fire|laugh|clap|wow)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['reaction'], properties: { reaction: { type: 'string', enum: ['like', 'love', 'fire', 'laugh', 'clap', 'wow'], example: 'fire' } } } } },
        },
        responses: { '200': { description: 'OK' } },
      },
      delete: { tags: ['Engagement'], summary: 'Remove reaction', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/engagement/posts/{postId}/save': {
      post: { tags: ['Engagement'], summary: 'Save post', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      delete: { tags: ['Engagement'], summary: 'Unsave post', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/engagement/saved': { get: { tags: ['Engagement'], summary: 'List saved posts (Tools -> Saved & archived)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/engagement/posts/{postId}/share': { post: { tags: ['Engagement'], summary: 'Record share/send (in_app|copy_link|whatsapp|external)', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } } },
    '/api/engagement/posts/{postId}/comments': {
      post: { tags: ['Engagement'], summary: 'Add comment or reply (parentId)', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' }, '403': { description: 'PRIVATE_ACCOUNT, PRIVATE_COMMUNITY, FORBIDDEN or BLOCKED: the viewer may not see this post' }, '404': { description: 'Post not found' } } },
      get: { tags: ['Engagement'], summary: 'List comments (?sort=top|newest&parentId=...). Send the access token when signed in; private-account posts answer only the author and accepted followers', responses: { '200': { description: 'OK' }, '403': { description: 'PRIVATE_ACCOUNT, PRIVATE_COMMUNITY, FORBIDDEN or BLOCKED: the viewer may not see this post' }, '404': { description: 'Post not found' } } },
    },
    '/api/engagement/comments/{commentId}': {
      delete: { tags: ['Engagement'], summary: 'Delete a comment or reply', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Deleted' } } },
    },
    '/api/engagement/comments/{commentId}/like': {
      post: { tags: ['Engagement'], summary: 'Like a comment', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      delete: { tags: ['Engagement'], summary: 'Unlike a comment', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/engagement/posts/metrics': { post: { tags: ['Engagement'], summary: 'Batch likes/comments/shares counts & viewer flags for feed cards. Posts the viewer may not see are left out of metrics', responses: { '200': { description: 'OK' } } } },
    '/api/engagement/activity': { get: { tags: ['Engagement'], summary: 'User activity history (Tools -> Your activity)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/engagement/reports': {
      post: {
        tags: ['Engagement'],
        summary: 'Report abusive post, story, comment, user, or community (used by community 3-dot menu)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['targetType', 'targetId', 'reason'],
                properties: {
                  targetType: { type: 'string', enum: ['post', 'story', 'comment', 'user', 'community'], example: 'community' },
                  targetId: { type: 'string', format: 'uuid', example: '7d1f6f52-2c25-44c0-9d8c-22c46d4c77f1' },
                  reason: { type: 'string', minLength: 2, maxLength: 80, example: 'spam' },
                  details: { type: 'string', maxLength: 1000, example: 'Repeated promotional spam links.' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Report submitted (deduplicated per open report)',
            content: {
              'application/json': {
                example: {
                  success: true,
                  report: {
                    id: '1c2d3e4f-5a6b-7c8d-9e0f-112233445566',
                    reporter_id: 'e1acfd6a-374e-4915-9aa7-bc0d17e148ca',
                    target_type: 'community',
                    target_id: '7d1f6f52-2c25-44c0-9d8c-22c46d4c77f1',
                    reason: 'spam',
                    details: 'Repeated promotional spam links.',
                    status: 'open',
                  },
                },
              },
            },
          },
        },
      },
    },
    // Admin Service (Service #7 — full INFLIQ Admin Console at infliq-admin.vercel.app)
    '/api/admin/bootstrap': {
      post: {
        tags: ['Admin'],
        summary: 'Create initial super_admin (only when 0 admins exist; requires x-bootstrap-secret header in production)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'name', 'password'],
                properties: {
                  email: { type: 'string', format: 'email', example: 'admin@infliq.in' },
                  name: { type: 'string', example: 'Super Admin' },
                  password: { type: 'string', minLength: 8, example: 'Admin@2026' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Created',
            content: { 'application/json': { example: { success: true, admin: { id: 'uuid', email: 'admin@infliq.in', name: 'Super Admin', role: 'super_admin' }, accessToken: 'jwt...' } } },
          },
        },
      },
    },
    '/api/admin/login': {
      post: {
        tags: ['Admin'],
        summary: 'Admin login (isolated ADMIN_JWT_SECRET)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email', example: 'admin@infliq.in' },
                  password: { type: 'string', example: 'Admin@2026' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'OK',
            content: { 'application/json': { example: { success: true, admin: { id: 'uuid', email: 'admin@infliq.in', name: 'INFLIQ Admin', role: 'super_admin' }, accessToken: 'jwt...' } } },
          },
        },
      },
    },
    '/api/admin/register': {
      post: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Register new admin/workspace account',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'email', 'password'],
                properties: {
                  name: { type: 'string', minLength: 2, maxLength: 120, example: 'Moderator Name' },
                  email: { type: 'string', format: 'email', example: 'mod@infliq.in' },
                  password: { type: 'string', minLength: 8, maxLength: 128, example: 'StrongPass@2026' },
                  workspace: { type: 'string', maxLength: 120, default: 'INFLIQ Global', example: 'INFLIQ Global' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Created',
            content: { 'application/json': { example: { success: true, admin: { id: 'uuid', email: 'mod@infliq.in', name: 'Moderator Name', role: 'moderator', workspace: 'INFLIQ Global', location: 'Hyderabad, IN' }, accessToken: 'jwt...' } } },
          },
        },
      },
    },
    '/api/admin/recover-password': {
      post: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Request admin password recovery link',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['email'], properties: { email: { type: 'string', format: 'email', example: 'admin@infliq.in' } } } } },
        },
        responses: {
          '200': {
            description: 'OK',
            content: { 'application/json': { example: { success: true, message: 'If an admin account exists for that email, recovery instructions have been sent.' } } },
          },
        },
      },
    },
    '/api/admin/unlock': {
      post: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Unlock Admin Lock Screen with password',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['password'], properties: { password: { type: 'string', example: 'Admin@2026' } } } } },
        },
        responses: {
          '200': { description: 'Unlocked', content: { 'application/json': { example: { success: true, unlocked: true } } } },
        },
      },
    },
    '/api/admin/me': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Get current Admin Profile (name, email, role, workspace, location)',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'OK',
            content: { 'application/json': { example: { success: true, admin: { id: 'uuid', name: 'INFLIQ Admin', email: 'admin@infliq.in', role: 'super_admin', workspace: 'INFLIQ Global', location: 'Hyderabad, IN', lastLoginAt: '2026-12-30T07:00:00Z' } } } },
          },
        },
      },
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Update Admin Profile (name, location, workspace)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  name: { type: 'string', minLength: 2, maxLength: 120, example: 'Vamsi Admin' },
                  location: { type: 'string', maxLength: 120, example: 'Hyderabad, IN' },
                  workspace: { type: 'string', maxLength: 120, example: 'INFLIQ Global' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'Updated',
            content: { 'application/json': { example: { success: true, admin: { id: 'uuid', name: 'Vamsi Admin', email: 'admin@infliq.in', role: 'super_admin', workspace: 'INFLIQ Global', location: 'Hyderabad, IN' } } } },
          },
        },
      },
    },
    '/api/admin/workspaces': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'List Admin Tenant Workspaces',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'OK',
            content: { 'application/json': { example: { success: true, workspaces: [{ id: 'infliq-global', name: 'INFLIQ Global', region: 'Global' }] } } },
          },
        },
      },
    },
    '/api/admin/search': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Admin global search across creators, posts & invoices (?q=...)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'q', in: 'query', required: false, schema: { type: 'string', example: 'creator' } }],
        responses: {
          '200': {
            description: 'OK',
            content: { 'application/json': { example: { success: true, query: 'creator', creators: [], posts: [], invoices: [] } } },
          },
        },
      },
    },
    '/api/admin/notifications': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'List Admin Console notifications + unreadCount',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'OK',
            content: { 'application/json': { example: { success: true, unreadCount: 2, notifications: [{ id: 'uuid', title: 'New verification request', is_read: false, created_at: '2026-12-30T07:00:00Z' }] } } },
          },
        },
      },
    },
    '/api/admin/notifications/read-all': {
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Mark all Admin notifications as read',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'OK', content: { 'application/json': { example: { success: true, unreadCount: 0 } } } },
        },
      },
    },
    '/api/admin/dashboard': {
      get: {
        tags: ['Admin'],
        summary: 'Full Admin Dashboard KPIs, engagement series, top cities, traffic sources & latest transactions (?period=week|month|year)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'period', in: 'query', schema: { type: 'string', enum: ['week', 'month', 'year'], default: 'year' } }],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                example: {
                  success: true,
                  period: 'year',
                  kpis: { totalUsers: 120, activeCreators: 85, monthlyRevenue: 49900, revenueGoalPercent: 76, liveRoomsCount: 2, openReportsCount: 4, flaggedPostsCount: 6 },
                  engagementSeries: [{ label: 'Jan', feed: 42, videos: 28, subscriptions: 18 }],
                  topCities: [{ city: 'Hyderabad, IN', creators: 120, growthPercent: 24.5 }],
                  trafficSources: [{ module: 'Feed & Stories', percent: 42 }],
                  platformActivity: [],
                  latestTransactions: [],
                },
              },
            },
          },
        },
      },
    },
    '/api/admin/users': {
      get: {
        tags: ['Admin'],
        summary: 'List users & creators (?limit=50&offset=0)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 50, maximum: 200 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                example: {
                  success: true,
                  users: [{ id: 'uuid', username: 'alex', name: 'Alex', email: 'alex@infliq.in', account_status: 'active', is_verified: false, created_at: '2026-12-30T07:00:00Z' }],
                },
              },
            },
          },
        },
      },
      post: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Add new INFLIQ Creator account (modal)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'username', 'email'],
                properties: {
                  name: { type: 'string', minLength: 2, maxLength: 120, example: 'Aarav Sharma' },
                  username: { type: 'string', minLength: 3, maxLength: 40, example: 'aarav_creates' },
                  email: { type: 'string', format: 'email', example: 'aarav@infliq.in' },
                  plan: { type: 'string', default: 'Creator Pro', example: 'Creator Pro' },
                  region: { type: 'string', default: 'Hyderabad, IN', example: 'Hyderabad, IN' },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Created',
            content: { 'application/json': { example: { success: true, creator: { username: 'aarav_creates', name: 'Aarav Sharma', email: 'aarav@infliq.in', plan: 'Creator Pro', region: 'Hyderabad, IN', status: 'active' } } } },
          },
        },
      },
    },
    '/api/admin/users/{id}': {
      delete: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Delete / ban user account',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Deleted', content: { 'application/json': { example: { success: true, deleted: true, userId: 'uuid' } } } } },
      },
    },
    '/api/admin/users/{id}/status': {
      post: {
        tags: ['Admin'],
        summary: 'Update user status (lowercase: active|suspended|banned)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['status'],
                properties: {
                  status: { type: 'string', enum: ['active', 'suspended', 'banned'], example: 'suspended' },
                  reason: { type: 'string', maxLength: 300, example: 'Spam activity' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'OK', content: { 'application/json': { example: { success: true, user: { id: 'uuid', account_status: 'suspended' } } } } } },
      },
    },
    '/api/admin/users/{id}/verification': {
      post: {
        tags: ['Admin'],
        summary: 'Toggle user verified badge',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['isVerified'], properties: { isVerified: { type: 'boolean', example: true } } } } },
        },
        responses: { '200': { description: 'OK', content: { 'application/json': { example: { success: true, user: { id: 'uuid', is_verified: true } } } } } },
      },
    },
    '/api/admin/verification-requests': {
      get: {
        tags: ['Admin'],
        summary: 'List verification badge applications (?status=pending|approved|rejected)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['pending', 'approved', 'rejected'], default: 'pending' } }],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                example: {
                  success: true,
                  requests: [{ id: 'uuid', user_id: 'uuid', username: 'alex', full_name: 'Alex', category: 'Creator', status: 'pending', created_at: '2026-12-30T07:00:00Z' }],
                },
              },
            },
          },
        },
      },
    },
    '/api/admin/verification-requests/{id}/review': {
      post: {
        tags: ['Admin'],
        summary: 'Approve or reject verification application (lowercase: approved|rejected)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['status'],
                properties: {
                  status: { type: 'string', enum: ['approved', 'rejected'], example: 'approved' },
                  reviewNote: { type: 'string', maxLength: 500, example: 'Identity verified via ID proof' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'OK', content: { 'application/json': { example: { success: true, request: { id: 'uuid', status: 'approved', review_note: 'Identity verified via ID proof' } } } } } },
      },
    },
    '/api/admin/moderation/posts': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'List Feed, Buzz & Stories moderation queue (?status=all|published|flagged|removed)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['all', 'published', 'flagged', 'removed'], default: 'all' } }],
        responses: {
          '200': {
            description: 'OK',
            content: { 'application/json': { example: { success: true, flaggedCount: 2, posts: [{ id: 'uuid', type: 'post', caption: 'Sample post', moderationStatus: 'published' }] } } },
          },
        },
      },
    },
    '/api/admin/moderation/posts/{id}': {
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Moderate post (lowercase action: approve|flag|remove)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['action'],
                properties: {
                  action: { type: 'string', enum: ['approve', 'flag', 'remove'], example: 'flag' },
                  reason: { type: 'string', maxLength: 300, example: 'Under review' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated', content: { 'application/json': { example: { success: true, postId: 'uuid', status: 'flagged' } } } } },
      },
    },
    '/api/admin/posts/{id}/remove': {
      post: {
        tags: ['Admin'],
        summary: 'Remove abusive post',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: false,
          content: { 'application/json': { schema: { type: 'object', properties: { reason: { type: 'string', maxLength: 300, example: 'Policy violation' } } } } },
        },
        responses: { '200': { description: 'OK', content: { 'application/json': { example: { success: true, removed: true } } } } },
      },
    },
    '/api/admin/reports': {
      get: {
        tags: ['Admin'],
        summary: 'Moderation reports queue (?status=open|resolved|dismissed)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['open', 'resolved', 'dismissed'], default: 'open' } }],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                example: {
                  success: true,
                  reports: [{ id: 'uuid', target_type: 'post', target_id: 'uuid', reason: 'spam', status: 'open', created_at: '2026-12-30T07:00:00Z' }],
                },
              },
            },
          },
        },
      },
    },
    '/api/admin/reports/{id}': {
      post: {
        tags: ['Admin'],
        summary: 'Resolve or dismiss report (lowercase: open|resolved|dismissed)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['open', 'resolved', 'dismissed'], example: 'resolved' } } } } },
        },
        responses: { '200': { description: 'OK', content: { 'application/json': { example: { success: true, report: { id: 'uuid', status: 'resolved' } } } } } },
      },
    },
    '/api/admin/videos': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'List Shorts & Vision hub items with reviewStatus & isFeatured',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'OK',
            content: { 'application/json': { example: { success: true, videos: [{ id: 'uuid', type: 'vision', title: 'Documentary', reviewStatus: 'approved', isFeatured: true }] } } },
          },
        },
      },
    },
    '/api/admin/videos/{id}': {
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Approve/Reject video or toggle Featured flag (lowercase: approved|pending|rejected)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  reviewStatus: { type: 'string', enum: ['approved', 'pending', 'rejected'], example: 'approved' },
                  isFeatured: { type: 'boolean', example: true },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated', content: { 'application/json': { example: { success: true, videoId: 'uuid', reviewStatus: 'approved', isFeatured: true } } } } },
      },
    },
    '/api/admin/live-streams': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'List LiveKit active & ended streams with telemetry',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'OK', content: { 'application/json': { example: { success: true, streams: [{ id: 'uuid', title: 'Creator Live', status: 'live', viewers_count: 142, bitrate: '4500 kbps' }] } } } },
        },
      },
    },
    '/api/admin/live-streams/{id}/terminate': {
      post: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Terminate an active live stream',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Terminated', content: { 'application/json': { example: { success: true, stream: { id: 'uuid', status: 'ended', viewers_count: 0 } } } } } },
      },
    },
    '/api/admin/events': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'List Global Pulse events with published/draft status',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'OK', content: { 'application/json': { example: { success: true, events: [{ id: 'uuid', title: 'Creator Summit', city: 'Hyderabad', status: 'published' }] } } } },
        },
      },
    },
    '/api/admin/events/{id}/status': {
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Toggle event status (lowercase: published|draft)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['published', 'draft'], example: 'published' } } } } },
        },
        responses: { '200': { description: 'Updated', content: { 'application/json': { example: { success: true, eventId: 'uuid', status: 'published' } } } } },
      },
    },
    '/api/admin/hashtags': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'List trending hashtags with pinnedToExplore flag',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'OK', content: { 'application/json': { example: { success: true, hashtags: [{ rank: 1, tag: 'infliq', postsCount: 240, pinnedToExplore: true }] } } } },
        },
      },
    },
    '/api/admin/hashtags/{tag}/pin': {
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Pin or unpin hashtag to Explore',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['pinnedToExplore'], properties: { pinnedToExplore: { type: 'boolean', example: true } } } } },
        },
        responses: { '200': { description: 'Updated', content: { 'application/json': { example: { success: true, tag: 'infliq', pinnedToExplore: true } } } } },
      },
    },
    '/api/admin/communities': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'List Communities Directory with verified status',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'OK', content: { 'application/json': { example: { success: true, communities: [{ id: 'uuid', name: 'Filmmakers India', membersCount: 320, isVerified: true }] } } } },
        },
      },
    },
    '/api/admin/communities/{id}/verify': {
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Toggle community Verified badge',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['isVerified'], properties: { isVerified: { type: 'boolean', example: true } } } } },
        },
        responses: { '200': { description: 'Updated', content: { 'application/json': { example: { success: true, communityId: 'uuid', isVerified: true } } } } },
      },
    },
    '/api/admin/billing/plans': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'List Subscription Plans + MRR & Renewal summary',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                example: {
                  success: true,
                  summary: { totalActiveSubscribers: 420, combinedMrr: 209580, renewalRate: 98.4 },
                  plans: [{ id: 'uuid', name: 'Creator Pro', price_monthly: 499, is_popular: true, active: true, subscribers_count: 280, features: ['Verified badge', 'Analytics'] }],
                },
              },
            },
          },
        },
      },
    },
    '/api/admin/billing/plans/{id}': {
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Configure / update Subscription Plan tier',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  name: { type: 'string', minLength: 2, maxLength: 100, example: 'Creator Pro' },
                  priceMonthly: { type: 'integer', minimum: 0, example: 499 },
                  isPopular: { type: 'boolean', example: true },
                  features: { type: 'array', items: { type: 'string' }, example: ['Verified badge', 'Priority support'] },
                  active: { type: 'boolean', example: true },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated', content: { 'application/json': { example: { success: true, plan: { id: 'uuid', name: 'Creator Pro', price_monthly: 499, is_popular: true, active: true } } } } } },
      },
    },
    '/api/admin/billing/invoices': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'List Invoices & Creator Payouts (?status=all|paid|pending|refund)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['all', 'paid', 'pending', 'refund'], default: 'all' } }],
        responses: {
          '200': {
            description: 'OK',
            content: { 'application/json': { example: { success: true, invoices: [{ id: 'uuid', invoice_code: 'INV-1001', customer_name: 'Aarav', plan_name: 'Creator Pro', amount: 499, status: 'paid', issued_at: '2026-12-30T07:00:00Z' }] } } },
          },
        },
      },
    },
    '/api/admin/billing/invoices/{id}/status': {
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Update invoice status (lowercase: paid|pending|refund)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['paid', 'pending', 'refund'], example: 'paid' } } } } },
        },
        responses: { '200': { description: 'Updated', content: { 'application/json': { example: { success: true, invoice: { id: 'uuid', status: 'paid' } } } } } },
      },
    },
    '/api/admin/settings/feature-flags': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Get Platform Feature Flags',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'OK', content: { 'application/json': { example: { success: true, flags: [{ key: 'ghost_notes', label: 'Ghost Notes', enabled: true }] } } } },
        },
      },
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Toggle a Platform Feature Flag (key, enabled)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['key', 'enabled'],
                properties: {
                  key: { type: 'string', minLength: 2, maxLength: 80, example: 'ghost_notes' },
                  enabled: { type: 'boolean', example: true },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated', content: { 'application/json': { example: { success: true, flag: { key: 'ghost_notes', enabled: true } } } } } },
      },
    },
    '/api/admin/audit-logs': {
      get: {
        tags: ['Admin'],
        summary: 'Immutable admin audit logs, newest first, paged with limit + offset (returns total & hasMore)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 50, minimum: 1, maximum: 200 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0, minimum: 0 } },
        ],
        responses: {
          '200': {
            description: 'OK',
            content: { 'application/json': { example: { success: true, logs: [{ id: 'uuid', admin_id: 'uuid', action: 'user.status.updated', target_type: 'user', target_id: 'uuid', created_at: '2026-12-30T07:00:00Z' }], total: 412, limit: 50, offset: 0, hasMore: true } } },
          },
        },
      },
    },

    // Admin Settings CMS CRUD (Privacy Policy, Terms of Use, Community Guidelines, FAQs, Help Topics, About INFLIQ)
    '/api/admin/content/policies': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'List all legal & policy documents (Privacy Policy, Terms of Use, Community Guidelines, Cookies, Licenses, Child Safety, Account Deletion, Copyright, Refund)',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'OK',
            content: { 'application/json': { example: { success: true, count: 9, policies: [{ id: 'uuid', slug: 'privacy-policy', title: 'Privacy Policy', subtitle: 'How we handle your data', content: '...', version: '1.0', effectiveDate: '2026-12-29', sortOrder: 1, isPublished: true }] } } },
          },
        },
      },
      post: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Create a new legal/policy document',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['slug', 'title', 'content'],
                properties: {
                  slug: { type: 'string', pattern: '^[a-z0-9-]+$', example: 'creator-monetization-policy' },
                  title: { type: 'string', minLength: 2, maxLength: 160, example: 'Creator Monetization Policy' },
                  subtitle: { type: 'string', maxLength: 255, example: 'Payout rules and eligibility' },
                  content: { type: 'string', example: 'Full policy text...' },
                  version: { type: 'string', maxLength: 32, default: '1.0', example: '1.0' },
                  effectiveDate: { type: 'string', format: 'date', example: '2026-12-30' },
                  sortOrder: { type: 'integer', default: 10, example: 10 },
                  isPublished: { type: 'boolean', default: true, example: true },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created', content: { 'application/json': { example: { success: true, policy: { id: 'uuid', slug: 'creator-monetization-policy', title: 'Creator Monetization Policy', version: '1.0', isPublished: true } } } } } },
      },
    },
    '/api/admin/content/policies/{slug}': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Get a single legal/policy document by slug (e.g. privacy-policy, terms-of-use)',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'OK', content: { 'application/json': { example: { success: true, policy: { id: 'uuid', slug: 'privacy-policy', title: 'Privacy Policy', content: '...', version: '1.0', isPublished: true } } } } } },
      },
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Update legal/policy document title, subtitle, content, version, effectiveDate, sortOrder, or isPublished',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  title: { type: 'string', minLength: 2, maxLength: 160 },
                  subtitle: { type: 'string', maxLength: 255 },
                  content: { type: 'string' },
                  version: { type: 'string', maxLength: 32 },
                  effectiveDate: { type: 'string', format: 'date', example: '2026-12-30' },
                  sortOrder: { type: 'integer', minimum: 0, maximum: 9999 },
                  isPublished: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated', content: { 'application/json': { example: { success: true, policy: { id: 'uuid', slug: 'privacy-policy', version: '1.1', isPublished: true } } } } } },
      },
      delete: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Delete a legal/policy document by slug',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Deleted', content: { 'application/json': { example: { success: true, deleted: true, slug: 'refund-policy' } } } } },
      },
    },
    '/api/admin/content/faqs': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'List all Settings FAQ items (Admin CRUD)',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'OK', content: { 'application/json': { example: { success: true, count: 5, faqs: [{ id: 'uuid', question: 'How do I verify my account?', category: 'Verification', answer: 'Open Settings -> Verified.', sortOrder: 1, isPublished: true }] } } } },
        },
      },
      post: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Create a new FAQ item',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['question', 'answer'],
                properties: {
                  question: { type: 'string', minLength: 3, maxLength: 255, example: 'How do I verify my account?' },
                  category: { type: 'string', minLength: 2, maxLength: 120, default: 'General', example: 'Verification' },
                  answer: { type: 'string', minLength: 3, example: 'Open Settings -> Verified and submit your ID proof.' },
                  sortOrder: { type: 'integer', default: 10, example: 6 },
                  isPublished: { type: 'boolean', default: true, example: true },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created', content: { 'application/json': { example: { success: true, faq: { id: 'uuid', question: 'How do I verify my account?', category: 'Verification', answer: '...', sortOrder: 6, isPublished: true } } } } } },
      },
    },
    '/api/admin/content/faqs/{id}': {
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Update an FAQ item',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  question: { type: 'string', minLength: 3, maxLength: 255 },
                  category: { type: 'string', minLength: 2, maxLength: 120 },
                  answer: { type: 'string', minLength: 3 },
                  sortOrder: { type: 'integer' },
                  isPublished: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated', content: { 'application/json': { example: { success: true, faq: { id: 'uuid', question: 'Updated question', isPublished: true } } } } } },
      },
      delete: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Delete an FAQ item',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Deleted', content: { 'application/json': { example: { success: true, deleted: true, id: 'uuid' } } } } },
      },
    },
    '/api/admin/content/help-topics': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'List all Help Center support topics (Admin CRUD)',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': { description: 'OK', content: { 'application/json': { example: { success: true, count: 4, topics: [{ id: 'uuid', slug: 'account-security', title: 'Account Security', description: 'Protect your account', content: '...', sortOrder: 1, isPublished: true }] } } } },
        },
      },
      post: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Create a new Help Center topic',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['slug', 'title', 'content'],
                properties: {
                  slug: { type: 'string', pattern: '^[a-z0-9-]+$', example: 'account-security' },
                  title: { type: 'string', minLength: 2, maxLength: 160, example: 'Account Security' },
                  description: { type: 'string', maxLength: 300, example: 'Protect your account with 2FA' },
                  content: { type: 'string', example: 'Enable two-factor authentication in Settings -> Security.' },
                  sortOrder: { type: 'integer', default: 10, example: 1 },
                  isPublished: { type: 'boolean', default: true, example: true },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created', content: { 'application/json': { example: { success: true, topic: { id: 'uuid', slug: 'account-security', title: 'Account Security', isPublished: true } } } } } },
      },
    },
    '/api/admin/content/help-topics/{id}': {
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Update a Help Center topic by id or slug',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  title: { type: 'string', minLength: 2, maxLength: 160 },
                  description: { type: 'string', maxLength: 300 },
                  content: { type: 'string' },
                  sortOrder: { type: 'integer' },
                  isPublished: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated', content: { 'application/json': { example: { success: true, topic: { id: 'uuid', slug: 'account-security', title: 'Account Security' } } } } } },
      },
      delete: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Delete a Help Center topic by id or slug',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Deleted', content: { 'application/json': { example: { success: true, deleted: true, id: 'account-security' } } } } },
      },
    },
    '/api/admin/content/about': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Get About INFLIQ banner, versions & support info',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                example: {
                  success: true,
                  about: { headline: 'A place to connect and create.', description: 'Share what inspires you...', supportEmail: 'support@infliq.app', websiteUrl: 'https://infliq.in', webVersion: 'V.01', mobileVersion: '1.0.0', updatedAt: '2026-12-30T07:00:00Z' },
                },
              },
            },
          },
        },
      },
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Update About INFLIQ headline, description, supportEmail, websiteUrl, webVersion & mobileVersion',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  headline: { type: 'string', minLength: 2, maxLength: 200, example: 'A place to connect and create.' },
                  description: { type: 'string', minLength: 2 },
                  supportEmail: { type: 'string', format: 'email', example: 'support@infliq.app' },
                  websiteUrl: { type: 'string', format: 'uri', example: 'https://infliq.in' },
                  webVersion: { type: 'string', maxLength: 32, example: 'V.02' },
                  mobileVersion: { type: 'string', maxLength: 32, example: '1.0.1' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated', content: { 'application/json': { example: { success: true, about: { headline: 'A place to connect and create.', webVersion: 'V.02', mobileVersion: '1.0.1' } } } } } },
      },
    },

    // Admin App Config, Banners, Support Tickets, Deletions & Exports
    '/api/admin/content/app-config': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Get App Config (maintenance mode + Android/iOS min & latest version + store URLs)',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                example: {
                  success: true,
                  config: {
                    maintenanceMode: false,
                    maintenanceMessage: '',
                    android: { minVersion: '1.0.0', latestVersion: '1.0.0', storeUrl: '' },
                    ios: { minVersion: '1.0.0', latestVersion: '1.0.0', storeUrl: '' },
                    updatedAt: '2026-12-30T07:00:00Z',
                  },
                },
              },
            },
          },
        },
      },
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Update App Config (maintenanceMode, maintenanceMessage, androidMinVersion, androidLatestVersion, iosMinVersion, iosLatestVersion, playStoreUrl, appStoreUrl)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  maintenanceMode: { type: 'boolean', example: false },
                  maintenanceMessage: { type: 'string', minLength: 3, maxLength: 500, example: 'Scheduled maintenance in progress.' },
                  androidMinVersion: { type: 'string', pattern: '^\\d+(\\.\\d+){0,3}$', example: '1.0.0' },
                  androidLatestVersion: { type: 'string', pattern: '^\\d+(\\.\\d+){0,3}$', example: '1.1.0' },
                  iosMinVersion: { type: 'string', pattern: '^\\d+(\\.\\d+){0,3}$', example: '1.0.0' },
                  iosLatestVersion: { type: 'string', pattern: '^\\d+(\\.\\d+){0,3}$', example: '1.1.0' },
                  playStoreUrl: { type: 'string', example: 'https://play.google.com/store/apps/details?id=in.infliq.app' },
                  appStoreUrl: { type: 'string', example: 'https://apps.apple.com/app/infliq/id000000000' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated', content: { 'application/json': { example: { success: true, config: { maintenanceMode: false, android: { minVersion: '1.0.0', latestVersion: '1.1.0', storeUrl: '' } } } } } } },
      },
    },
    '/api/admin/content/banners': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'List in-app announcement banners',
        security: [{ bearerAuth: [] }],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                example: {
                  success: true,
                  count: 1,
                  banners: [{ id: 'uuid', title: 'Welcome to INFLIQ', message: 'Explore Vision videos!', ctaLabel: 'Explore', ctaUrl: 'https://infliq.in/vision', platform: 'all', severity: 'info', isDismissible: true, startsAt: '2026-12-30T00:00:00Z', endsAt: null, isActive: true, createdAt: '2026-12-30T07:00:00Z' }],
                },
              },
            },
          },
        },
      },
      post: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Create in-app announcement banner (aliases accepted: subtitle->message, actionUrl->ctaUrl, placement->platform, active->isActive)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['title'],
                properties: {
                  title: { type: 'string', minLength: 2, maxLength: 160, example: 'Scheduled Maintenance' },
                  message: { type: 'string', maxLength: 500, default: '', example: 'Brief upgrade tonight at 2 AM IST.' },
                  ctaLabel: { type: 'string', maxLength: 60, default: '', example: 'Learn more' },
                  ctaUrl: { type: 'string', maxLength: 255, default: '', example: 'https://infliq.in/updates' },
                  platform: { type: 'string', enum: ['all', 'web', 'mobile'], default: 'all', example: 'all' },
                  severity: { type: 'string', enum: ['info', 'success', 'warning', 'critical'], default: 'info', example: 'info' },
                  isDismissible: { type: 'boolean', default: true, example: true },
                  startsAt: { type: 'string', format: 'date-time', example: '2026-12-30T00:00:00.000Z' },
                  endsAt: { type: 'string', format: 'date-time', nullable: true, example: null },
                  isActive: { type: 'boolean', default: true, example: true },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Created',
            content: { 'application/json': { example: { success: true, banner: { id: 'uuid', title: 'Scheduled Maintenance', message: 'Brief upgrade tonight at 2 AM IST.', ctaLabel: 'Learn more', ctaUrl: 'https://infliq.in/updates', platform: 'all', severity: 'info', isDismissible: true, isActive: true } } } },
          },
        },
      },
    },
    '/api/admin/content/banners/{id}': {
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Update an in-app banner (also accepts aliases subtitle, actionUrl, placement, active)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  title: { type: 'string', minLength: 2, maxLength: 160 },
                  message: { type: 'string', maxLength: 500 },
                  ctaLabel: { type: 'string', maxLength: 60 },
                  ctaUrl: { type: 'string', maxLength: 255 },
                  platform: { type: 'string', enum: ['all', 'web', 'mobile'] },
                  severity: { type: 'string', enum: ['info', 'success', 'warning', 'critical'] },
                  isDismissible: { type: 'boolean' },
                  startsAt: { type: 'string', format: 'date-time' },
                  endsAt: { type: 'string', format: 'date-time', nullable: true },
                  isActive: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated', content: { 'application/json': { example: { success: true, banner: { id: 'uuid', title: 'Updated Banner', isActive: false } } } } } },
      },
      delete: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Delete an in-app banner',
        security: [{ bearerAuth: [] }],
        responses: { '200': { description: 'Deleted', content: { 'application/json': { example: { success: true, deleted: true, id: 'uuid' } } } } },
      },
    },
    '/api/admin/support/tickets': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Support tickets inbox (?status=all|open|in_progress|resolved|closed&q=&limit=&offset=) with per-status counts',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['all', 'open', 'in_progress', 'resolved', 'closed'], default: 'all' } },
          { name: 'q', in: 'query', schema: { type: 'string' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 50, maximum: 200 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                example: {
                  success: true,
                  total: 12,
                  counts: { open: 5, in_progress: 3, resolved: 3, closed: 1 },
                  tickets: [{ id: 'uuid', userId: 'uuid', username: 'alex', userEmail: 'alex@infliq.in', category: 'bug', subject: 'Upload issue', description: 'Details...', attachmentUrl: null, status: 'open', adminReply: null, repliedAt: null, resolvedBy: null, createdAt: '2026-12-30T07:00:00Z', updatedAt: '2026-12-30T07:00:00Z' }],
                },
              },
            },
          },
        },
      },
    },
    '/api/admin/support/tickets/{id}': {
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Reply to / change status of a support ticket (status, adminReply). User sees adminReply in GET /api/support/tickets',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  status: { type: 'string', enum: ['open', 'in_progress', 'resolved', 'closed'], example: 'resolved' },
                  adminReply: { type: 'string', maxLength: 2000, example: 'We fixed the issue on your account.' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated', content: { 'application/json': { example: { success: true, ticket: { id: 'uuid', status: 'resolved', adminReply: 'We fixed the issue on your account.', repliedAt: '2026-12-30T07:30:00Z' } } } } } },
      },
    },
    '/api/admin/account-requests/deletions': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Account deletion request queue (?status=scheduled|cancelled|completed|all&limit=50&offset=0)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['all', 'scheduled', 'cancelled', 'completed'], default: 'scheduled' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 50, maximum: 200 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                example: {
                  success: true,
                  total: 1,
                  requests: [{ id: 'uuid', userId: 'uuid', username: 'alex', userEmail: 'alex@infliq.in', accountStatus: 'pending_deletion', reason: 'Taking a break', status: 'scheduled', scheduledFor: '2027-01-29T07:00:00Z', processedAt: null, processedBy: null, createdAt: '2026-12-30T07:00:00Z' }],
                },
              },
            },
          },
        },
      },
    },
    '/api/admin/account-requests/deletions/{id}': {
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Process deletion request: action=cancel (restore account) or action=execute (anonymize account, revoke sessions)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['action'],
                properties: {
                  action: { type: 'string', enum: ['cancel', 'execute'], example: 'cancel' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'OK', content: { 'application/json': { example: { success: true, request: { id: 'uuid', status: 'cancelled' } } } } } },
      },
    },
    '/api/admin/account-requests/exports': {
      get: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Data export request queue (?status=queued|processing|ready|failed|all&limit=50&offset=0)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string', enum: ['all', 'queued', 'processing', 'ready', 'failed'], default: 'all' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 50, maximum: 200 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                example: {
                  success: true,
                  total: 1,
                  requests: [{ id: 'uuid', userId: 'uuid', username: 'alex', userEmail: 'alex@infliq.in', format: 'json', status: 'queued', downloadUrl: null, expiresAt: null, processedAt: null, createdAt: '2026-12-30T07:00:00Z' }],
                },
              },
            },
          },
        },
      },
    },
    '/api/admin/account-requests/exports/{id}': {
      patch: {
        tags: ['Admin'],
        'x-new': true,
        summary: 'Update export request status (status=ready requires downloadUrl)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['status'],
                properties: {
                  status: { type: 'string', enum: ['queued', 'processing', 'ready', 'failed'], example: 'ready' },
                  downloadUrl: { type: 'string', format: 'uri', example: 'https://d3i9ihlcl2p2ds.cloudfront.net/exports/user-export.zip' },
                  expiresInDays: { type: 'integer', minimum: 1, maximum: 30, default: 7, example: 7 },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Updated', content: { 'application/json': { example: { success: true, request: { id: 'uuid', status: 'ready', downloadUrl: 'https://d3i9ihlcl2p2ds.cloudfront.net/exports/user-export.zip', expiresAt: '2027-01-06T07:00:00Z' } } } } } },
      },
    },

    // Public Settings View APIs (Mobile App & Web /settings)
    '/api/content/app-config': {
      get: {
        tags: ['Profile & Settings'],
        'x-new': true,
        summary: 'Public app config: maintenance flag + force/optional update check (?platform=android|ios&version=1.0.0 returns updateRequired/updateAvailable)',
        parameters: [
          { name: 'platform', in: 'query', schema: { type: 'string', example: 'android' } },
          { name: 'version', in: 'query', schema: { type: 'string', example: '1.0.0' } },
        ],
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/content/banners': {
      get: {
        tags: ['Profile & Settings'],
        'x-new': true,
        summary: 'Public active in-app announcement banners (?platform=web|mobile)',
        parameters: [{ name: 'platform', in: 'query', schema: { type: 'string', example: 'mobile' } }],
        responses: { '200': { description: 'OK' } },
      },
    },
    '/legal': { get: { tags: ['Profile & Settings'], 'x-new': true, summary: 'Public HTML page listing all policies (use as Play Store / App Store legal URL)', responses: { '200': { description: 'HTML' } } } },
    '/legal/{slug}': { get: { tags: ['Profile & Settings'], 'x-new': true, summary: 'Public HTML policy page, e.g. /legal/privacy-policy, /legal/child-safety-policy, /legal/account-deletion-policy', responses: { '200': { description: 'HTML' } } } },
    '/delete-account': { get: { tags: ['Profile & Settings'], 'x-new': true, summary: 'Public HTML account deletion page (Google Play Data safety deletion URL)', responses: { '200': { description: 'HTML' } } } },
    '/api/content/settings': { get: { tags: ['Profile & Settings'], 'x-new': true, summary: 'Public bundle for /settings (About INFLIQ, Policies, FAQs & Help Topics in 1 call)', responses: { '200': { description: 'OK' } } } },
    '/api/content/policies': { get: { tags: ['Profile & Settings'], 'x-new': true, summary: 'Public list of published legal policies (Privacy Policy, Terms of Use, Community Guidelines, Cookies, Licenses)', responses: { '200': { description: 'OK' } } } },
    '/api/content/policies/{slug}': { get: { tags: ['Profile & Settings'], 'x-new': true, summary: 'Public view single policy by slug (e.g. privacy-policy, terms-of-use, community-guidelines)', responses: { '200': { description: 'OK' } } } },
    '/api/content/faqs': {
      get: {
        tags: ['Profile & Settings'],
        'x-new': true,
        summary: 'Public list of published FAQs (?q=search&category=)',
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string' } },
          { name: 'category', in: 'query', schema: { type: 'string' } },
        ],
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/content/help-topics': {
      get: {
        tags: ['Profile & Settings'],
        'x-new': true,
        summary: 'Public list of published Help Center topics (?q=search)',
        parameters: [{ name: 'q', in: 'query', schema: { type: 'string' } }],
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/content/help-topics/{slug}': { get: { tags: ['Profile & Settings'], 'x-new': true, summary: 'Public view single Help Center topic by slug', responses: { '200': { description: 'OK' } } } },
    '/api/content/about': { get: { tags: ['Profile & Settings'], 'x-new': true, summary: 'Public view About INFLIQ info + published policies list', responses: { '200': { description: 'OK' } } } },

    // Payment Service (Service #8 — Easebuzz)
    '/api/payments/orders': {
      post: {
        tags: ['Payments'],
        summary: 'Initiate idempotent Easebuzz payment (returns accessKey & paymentUrl)',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['amountMinor', 'purpose'],
                properties: {
                  amountMinor: { type: 'integer', minimum: 1, maximum: 100000000, example: 49900, description: 'Amount in paise (49900 = INR 499.00)' },
                  currency: { type: 'string', enum: ['INR'], example: 'INR' },
                  purpose: { type: 'string', enum: ['creator_tip', 'subscription', 'boost', 'badge'], example: 'subscription' },
                  firstname: { type: 'string', example: 'Infliq User' },
                  email: { type: 'string', format: 'email', example: 'user@infliq.com' },
                  phone: { type: 'string', example: '9999999999' },
                  surl: { type: 'string', format: 'uri' },
                  furl: { type: 'string', format: 'uri' },
                  metadata: { type: 'object' },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created' } },
      },
      get: { tags: ['Payments'], summary: 'List user payment history', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/payments/orders/{id}': { get: { tags: ['Payments'], summary: 'Get order details', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/payments/orders/{id}/verify': { post: { tags: ['Payments'], summary: 'Verify Easebuzz checkout result', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Captured' } } } },
    '/api/payments/orders/{id}/refund': { post: { tags: ['Payments'], summary: 'Refund captured order', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Refunded' } } } },
    '/api/payments/webhooks/easebuzz': { post: { tags: ['Payments'], summary: 'Easebuzz SHA-512 reverse-hash verified webhook/callback', responses: { '200': { description: 'OK' } } } },
  },
};
