import { HttpError } from '@infliq/shared';
import { INTERNAL_TOKEN } from '../config';

export async function internalFetch(url: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'x-internal-token': INTERNAL_TOKEN,
      ...(init?.headers || {}),
    },
    signal: AbortSignal.timeout(5000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new HttpError(res.status, (body as { error?: string }).error || 'Upstream service error', 'UPSTREAM_ERROR');
  }
  return body;
}
