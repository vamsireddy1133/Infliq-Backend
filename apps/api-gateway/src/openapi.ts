export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'INFLIQ API',
    version: '2.2.0',
    description:
      'Unified Production API Gateway for INFLIQ Mobile & Web. Tap any module below to expand its endpoints, or use the global search bar above to check if an API is available.',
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
                  username: { type: 'string', example: 'vamsireddy' },
                  name: { type: 'string', example: 'Vamsi Reddy' },
                },
              },
            },
          },
        },
        responses: { '200': { description: 'Verified & JWT issued' } },
      },
    },
    '/api/auth/register': {
      post: {
        tags: ['Authentication'],
        summary: 'Register new user (otp optional; staging static OTP: 123456)',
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
                  email: { type: 'string', example: 'vamsi@example.com' },
                  phone: { type: 'string', example: '8309470360' },
                  password: { type: 'string', example: 'Vamsi@12345' },
                  otp: { type: 'string', example: '123456' },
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
        summary: 'Login with username, email, or mobile + rememberMe (returns 2FA challenge if enabled)',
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
    '/api/auth/forgot-password': { post: { tags: ['Authentication'], summary: 'Send password reset code to email or mobile', responses: { '200': { description: 'Sent' } } } },
    '/api/auth/reset-password': { post: { tags: ['Authentication'], summary: 'Reset password using code & revoke all sessions', responses: { '200': { description: 'Reset' } } } },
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
      get: { tags: ['Profile & Settings'], summary: 'Get Personal Information (name, username, email, phone, location, bio, avatar)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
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
    '/api/users/me/preferences/accessibility': { patch: { tags: ['Profile & Settings'], summary: 'Update Accessibility toggles (contrast, motion, autoplay, captions, image descriptions)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/users/me/verification-request': {
      get: { tags: ['Profile & Settings'], summary: 'Get verification badge eligibility & request status', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      post: { tags: ['Profile & Settings'], summary: 'Submit Verified badge application', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } },
    },
    '/api/users/me/account-type': { patch: { tags: ['Profile & Settings'], summary: 'Switch account type (personal | creator | business)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/users/me/data-export': {
      post: { tags: ['Profile & Settings'], summary: 'Request "Download your information" export', security: [{ bearerAuth: [] }], responses: { '202': { description: 'Queued' } } },
      get: { tags: ['Profile & Settings'], summary: 'List data export requests', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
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
    '/api/social/requests/outgoing': { get: { tags: ['Social Graph & Communities'], summary: 'List outgoing follow/friend requests', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/social/requests/{requestId}/accept': { post: { tags: ['Social Graph & Communities'], summary: 'Accept follow/friend request', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/social/requests/{requestId}/reject': { post: { tags: ['Social Graph & Communities'], summary: 'Reject follow/friend request', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/social/privacy': {
      get: { tags: ['Social Graph & Communities'], summary: 'Get Friends & Social privacy settings', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      patch: { tags: ['Social Graph & Communities'], summary: 'Update Friends & Social privacy settings', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/social/communities': {
      post: { tags: ['Social Graph & Communities'], summary: 'Create community/group', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } },
      get: { tags: ['Social Graph & Communities'], summary: 'List/discover communities', responses: { '200': { description: 'OK' } } },
    },
    '/api/social/communities/mine': { get: { tags: ['Social Graph & Communities'], summary: 'List joined communities', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/social/communities/{id}/join': { post: { tags: ['Social Graph & Communities'], summary: 'Join community', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/social/communities/{id}/leave': { delete: { tags: ['Social Graph & Communities'], summary: 'Leave community', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/social/communities/{id}/members': { get: { tags: ['Social Graph & Communities'], summary: 'List community members (Redis MGET hydrated)', responses: { '200': { description: 'OK' } } } },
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
                  caption: { type: 'string', example: 'Hello INFLIQ!' },
                  visibility: { type: 'string', enum: ['public', 'followers', 'private'], example: 'public' },
                  mediaIds: { type: 'array', items: { type: 'string' }, example: [] },
                },
              },
            },
          },
        },
        responses: { '201': { description: 'Created' } },
      },
      get: { tags: ['Posts, Stories & Media'], summary: 'List posts with filters (type, feedChannel, communityId, authorId, category)', responses: { '200': { description: 'OK' } } },
    },
    '/api/posts/stories': { get: { tags: ['Posts, Stories & Media'], summary: 'List active 24h stories (own + following, sorted unseen-first with hasSeen)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/posts/stories/archive': { get: { tags: ['Posts, Stories & Media'], 'x-new': true, summary: 'List owner expired/archived stories (Story Archive)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/posts/search': { get: { tags: ['Posts, Stories & Media'], 'x-new': true, summary: 'Search public posts by caption, title, hashtag, or location (?q=...)', responses: { '200': { description: 'OK' } } } },
    '/api/search': {
      get: {
        tags: ['Feeds'],
        'x-new': true,
        summary: 'Unified Global Search across users, posts & communities (?q=...&type=all|users|posts|communities)',
        parameters: [
          { name: 'q', in: 'query', required: true, schema: { type: 'string', example: 'travel' } },
          { name: 'type', in: 'query', required: false, schema: { type: 'string', enum: ['all', 'users', 'posts', 'communities'] } },
        ],
        responses: { '200': { description: 'OK' } },
      },
    },
    '/api/posts/shorts': { get: { tags: ['Posts, Stories & Media'], summary: 'List short vertical videos', responses: { '200': { description: 'OK' } } } },
    '/api/posts/vision': { get: { tags: ['Posts, Stories & Media'], summary: 'List Vision long-form videos', responses: { '200': { description: 'OK' } } } },
    '/api/posts/ghost-notes': { get: { tags: ['Posts, Stories & Media'], summary: 'List Ghost Notes', responses: { '200': { description: 'OK' } } } },
    '/api/posts/archived': { get: { tags: ['Posts, Stories & Media'], summary: 'List archived posts (Tools -> Saved & archived)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/posts/{id}': {
      get: { tags: ['Posts, Stories & Media'], summary: 'Get post detail with media, author & taggedUsers', responses: { '200': { description: 'OK' } } },
      patch: { tags: ['Posts, Stories & Media'], summary: 'Edit post or toggle archive', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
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
      post: { tags: ['Engagement'], summary: 'Like a post', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      delete: { tags: ['Engagement'], summary: 'Unlike a post', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/engagement/posts/{postId}/likes': { get: { tags: ['Engagement'], summary: 'List users who liked a post (MGET hydrated)', responses: { '200': { description: 'OK' } } } },
    '/api/engagement/posts/{postId}/react': {
      post: { tags: ['Engagement'], summary: 'React to a post (like|love|fire|laugh|clap|wow)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      delete: { tags: ['Engagement'], summary: 'Remove reaction', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/engagement/posts/{postId}/save': {
      post: { tags: ['Engagement'], summary: 'Save post', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      delete: { tags: ['Engagement'], summary: 'Unsave post', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/engagement/saved': { get: { tags: ['Engagement'], summary: 'List saved posts (Tools -> Saved & archived)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/engagement/posts/{postId}/share': { post: { tags: ['Engagement'], summary: 'Record share/send (in_app|copy_link|whatsapp|external)', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } } },
    '/api/engagement/posts/{postId}/comments': {
      post: { tags: ['Engagement'], summary: 'Add comment or reply (parentId)', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } },
      get: { tags: ['Engagement'], summary: 'List comments (?sort=top|newest&parentId=...)', responses: { '200': { description: 'OK' } } },
    },
    '/api/engagement/comments/{commentId}': {
      delete: { tags: ['Engagement'], summary: 'Delete a comment or reply', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Deleted' } } },
    },
    '/api/engagement/comments/{commentId}/like': {
      post: { tags: ['Engagement'], summary: 'Like a comment', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
      delete: { tags: ['Engagement'], summary: 'Unlike a comment', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/engagement/posts/metrics': { post: { tags: ['Engagement'], summary: 'Batch likes/comments/shares counts & viewer flags for feed cards', responses: { '200': { description: 'OK' } } } },
    '/api/engagement/activity': { get: { tags: ['Engagement'], summary: 'User activity history (Tools -> Your activity)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/engagement/reports': { post: { tags: ['Engagement'], summary: 'Report abusive post, comment, or user', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } } },
    // Admin Service (Service #7 — isolated /api/admin/* for Admin Panel dev)
    '/api/admin/bootstrap': { post: { tags: ['Admin'], summary: 'Create initial super_admin (only when 0 admins exist)', responses: { '201': { description: 'Created' } } } },
    '/api/admin/login': { post: { tags: ['Admin'], summary: 'Admin login (isolated ADMIN_JWT_SECRET)', responses: { '200': { description: 'OK' } } } },
    '/api/admin/dashboard': { get: { tags: ['Admin'], summary: 'Admin dashboard summary (open reports, pending verifications, audit logs)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/admin/users': { get: { tags: ['Admin'], summary: 'List users', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/admin/users/{id}/status': { post: { tags: ['Admin'], summary: 'Update user status (active|suspended|banned)', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/admin/users/{id}/verification': { post: { tags: ['Admin'], summary: 'Toggle user verified badge', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/admin/verification-requests': { get: { tags: ['Admin'], summary: 'List pending verification badge applications', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/admin/verification-requests/{id}/review': { post: { tags: ['Admin'], summary: 'Approve or reject verification application', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/admin/posts/{id}/remove': { post: { tags: ['Admin'], summary: 'Remove abusive post', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/admin/reports': { get: { tags: ['Admin'], summary: 'Moderation queue', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/admin/reports/{id}': { post: { tags: ['Admin'], summary: 'Resolve or dismiss report', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/admin/audit-logs': { get: { tags: ['Admin'], summary: 'Immutable admin audit logs', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },

    // Payment Service (Service #8 — Easebuzz)
    '/api/payments/orders': {
      post: { tags: ['Payments'], summary: 'Initiate idempotent Easebuzz payment (returns accessKey & paymentUrl)', security: [{ bearerAuth: [] }], responses: { '201': { description: 'Created' } } },
      get: { tags: ['Payments'], summary: 'List user payment history', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } },
    },
    '/api/payments/orders/{id}': { get: { tags: ['Payments'], summary: 'Get order details', security: [{ bearerAuth: [] }], responses: { '200': { description: 'OK' } } } },
    '/api/payments/orders/{id}/verify': { post: { tags: ['Payments'], summary: 'Verify Easebuzz checkout result', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Captured' } } } },
    '/api/payments/orders/{id}/refund': { post: { tags: ['Payments'], summary: 'Refund captured order', security: [{ bearerAuth: [] }], responses: { '200': { description: 'Refunded' } } } },
    '/api/payments/webhooks/easebuzz': { post: { tags: ['Payments'], summary: 'Easebuzz SHA-512 reverse-hash verified webhook/callback', responses: { '200': { description: 'OK' } } } },
  },
};
