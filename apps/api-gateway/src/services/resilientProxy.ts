import type { IncomingMessage } from 'http';
import type { Request, RequestHandler, Response } from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import type { CallOutcome, CircuitBreaker } from './circuitBreaker';

/** Gateway-level statuses that mean the service itself is unhealthy. A plain 500 may be one bad request. */
const UNHEALTHY_STATUSES = new Set([502, 503, 504]);

interface ProxyCall {
  report: (outcome: CallOutcome) => void;
  timer?: NodeJS.Timeout;
  timedOut: boolean;
}

interface ProxyOptions {
  prefix: string;
  target: string;
  timeoutMs: number;
  breaker: CircuitBreaker;
  logError: (message: string, meta: Record<string, unknown>) => void;
}

/**
 * Proxies a route prefix with a maximum wait and a circuit breaker.
 * The timer covers the wait for response headers, then any silent gap in the body.
 * Event streams are exempt from the second part because they are meant to stay open.
 */
export function createResilientProxy({ prefix, target, timeoutMs, breaker, logError }: ProxyOptions): RequestHandler {
  const calls = new WeakMap<IncomingMessage, ProxyCall>();

  const proxy = createProxyMiddleware<Request, Response>({
    target,
    changeOrigin: true,
    pathRewrite: (p) => `${prefix}${p}`,
    on: {
      proxyReq: (proxyReq, req) => {
        const call = calls.get(req);
        if (!call) return;
        call.timer = setTimeout(() => {
          call.timedOut = true;
          proxyReq.destroy(new Error(`No response within ${timeoutMs}ms`));
        }, timeoutMs);
      },
      proxyRes: (proxyRes, req, res) => {
        const call = calls.get(req);
        clearTimeout(call?.timer);
        call?.report(UNHEALTHY_STATUSES.has(proxyRes.statusCode || 0) ? 'failure' : 'success');
        if (!String(proxyRes.headers['content-type'] || '').includes('text/event-stream')) {
          proxyRes.setTimeout(timeoutMs, () => {
            logError('Upstream stalled mid-response', { prefix, target, timeoutMs });
            res.destroy();
            proxyRes.destroy();
          });
        }
      },
      error: (err, req, res) => {
        const call = calls.get(req);
        clearTimeout(call?.timer);
        call?.report('failure');
        logError('Upstream proxy error', { prefix, target, error: err.message, timedOut: Boolean(call?.timedOut) });
        if (!('status' in res) || typeof res.status !== 'function' || res.headersSent) return;
        if (call?.timedOut) {
          res.status(504).json({ success: false, code: 'GATEWAY_TIMEOUT', error: 'The service took too long to respond' });
        } else {
          res.status(502).json({ success: false, code: 'BAD_GATEWAY', error: 'Upstream service unavailable' });
        }
      },
    },
  });

  return (req, res, next) => {
    const report = breaker.acquire();
    if (!report) {
      res.setHeader('Retry-After', String(breaker.retryAfterSeconds()));
      res.status(503).json({
        success: false,
        code: 'SERVICE_UNAVAILABLE',
        error: 'This service is temporarily unavailable, please try again shortly',
      });
      return;
    }
    const call: ProxyCall = { report, timedOut: false };
    calls.set(req, call);
    // The client left before an answer: free the slot without judging the service
    res.once('close', () => {
      clearTimeout(call.timer);
      report('ignored');
    });
    void proxy(req, res, next);
  };
}
