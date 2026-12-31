import { getInternalServiceToken, HttpError } from '@infliq/shared';
import { POSTS_SERVICE_URL } from '../config';

export interface PostAccess {
  id: string;
  author_id: string;
  type?: string;
  expires_at?: string | null;
  comments_disabled?: boolean;
}

/** post-media-service owns the rules on who may see a post. If it cannot answer, nothing is shown. */
async function askPosts<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${POSTS_SERVICE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-internal-token': getInternalServiceToken() },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(4000),
  }).catch(() => null);
  const data = (await res?.json().catch(() => null)) as (T & { error?: string; code?: string }) | null;
  if (res?.ok && data) return data;
  if (data?.code && (res?.status === 404 || res?.status === 403)) {
    throw new HttpError(res.status, data.error || 'You do not have access to this post', data.code);
  }
  throw new HttpError(503, 'Could not check access to this post. Please try again.', 'SERVICE_UNAVAILABLE');
}

/** Returns the post, or throws 403/404 when this viewer may not see it. */
export async function requirePostAccess(postId: string, viewerId?: string): Promise<PostAccess> {
  return (await askPosts<{ post: PostAccess }>('/internal/posts/access', { postId, viewerId })).post;
}

export async function accessiblePostIds(postIds: string[], viewerId?: string): Promise<string[]> {
  if (postIds.length === 0) return [];
  return (await askPosts<{ ids: string[] }>('/internal/posts/accessible-ids', { postIds, viewerId })).ids;
}
