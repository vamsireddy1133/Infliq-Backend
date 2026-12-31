export interface UserSummary {
  id: string;
  username: string;
  name: string;
  avatar: string | null;
  isVerified: boolean;
  isPrivate?: boolean;
  accountStatus: string;
}

export interface JwtUserPayload {
  sub: string;
  username: string;
  role: 'user' | 'admin' | 'moderator';
  type: 'access' | 'refresh';
  sid?: string;
  jti?: string;
  iat?: number;
  exp?: number;
}

export interface MediaJobPayload {
  mediaId: string;
  postId?: string;
  ownerId: string;
  s3Key: string;
  mimeType: string;
  kind: 'image' | 'video';
}

export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code = 'ERROR',
    /** Extra fields for the client. They are sent as they are, so never put private data here. */
    public readonly extra: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'HttpError';
  }
}
