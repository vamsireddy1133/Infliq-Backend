export type CircuitState = 'closed' | 'open' | 'half-open';
export type CallOutcome = 'success' | 'failure' | 'ignored';

export interface CircuitBreakerOptions {
  /** Failures are only judged over this recent window. */
  windowMs?: number;
  /** Calls needed in the window before the circuit may open. */
  minCalls?: number;
  /** Share of failed calls (0-1) that opens the circuit. */
  failureRate?: number;
  /** How long to stop sending requests before testing recovery. */
  openMs?: number;
  /** Test requests allowed at once, and successes needed to close. */
  halfOpenCalls?: number;
  onStateChange?: (from: CircuitState, to: CircuitState) => void;
  now?: () => number;
}

/** Stops sending requests to a failing service, then lets a few through to test recovery. */
export class CircuitBreaker {
  private current: CircuitState = 'closed';
  private calls: Array<{ at: number; failed: boolean }> = [];
  private openedAt = 0;
  private probesInFlight = 0;
  private probeSuccesses = 0;
  /** Bumped on every state change so results from an earlier state are not counted. */
  private generation = 0;
  private readonly opts: Required<Omit<CircuitBreakerOptions, 'onStateChange'>>;
  private readonly onStateChange?: CircuitBreakerOptions['onStateChange'];

  constructor({ onStateChange, ...options }: CircuitBreakerOptions = {}) {
    this.onStateChange = onStateChange;
    this.opts = { windowMs: 30_000, minCalls: 10, failureRate: 0.5, openMs: 15_000, halfOpenCalls: 3, now: Date.now, ...options };
  }

  get state(): CircuitState {
    return this.current;
  }

  retryAfterSeconds(): number {
    return Math.max(1, Math.ceil((this.openedAt + this.opts.openMs - this.opts.now()) / 1000));
  }

  /** Returns a function that must be called with the outcome, or null when the request must not be sent. */
  acquire(): ((outcome: CallOutcome) => void) | null {
    if (this.current === 'open') {
      if (this.opts.now() - this.openedAt < this.opts.openMs) return null;
      this.moveTo('half-open');
    }
    const isProbe = this.current === 'half-open';
    if (isProbe) {
      if (this.probesInFlight + this.probeSuccesses >= this.opts.halfOpenCalls) return null;
      this.probesInFlight += 1;
    }
    const generation = this.generation;
    let reported = false;
    return (outcome) => {
      if (reported) return;
      reported = true;
      if (generation !== this.generation) return;
      if (isProbe) this.recordProbe(outcome);
      else if (outcome !== 'ignored') this.recordCall(outcome === 'failure');
    };
  }

  private recordProbe(outcome: CallOutcome) {
    this.probesInFlight -= 1;
    if (outcome === 'failure') this.moveTo('open');
    else if (outcome === 'success' && ++this.probeSuccesses >= this.opts.halfOpenCalls) this.moveTo('closed');
  }

  private recordCall(failed: boolean) {
    const now = this.opts.now();
    this.calls.push({ at: now, failed });
    // Successes can never open the circuit, so the window is only evaluated on a failure
    if (!failed && this.calls.length < 1000) return;
    this.calls = this.calls.filter((c) => now - c.at <= this.opts.windowMs);
    const failures = this.calls.filter((c) => c.failed).length;
    if (failed && this.calls.length >= this.opts.minCalls && failures / this.calls.length >= this.opts.failureRate) {
      this.moveTo('open');
    }
  }

  private moveTo(next: CircuitState) {
    const from = this.current;
    this.current = next;
    this.generation += 1;
    this.calls = [];
    this.probesInFlight = 0;
    this.probeSuccesses = 0;
    if (next === 'open') this.openedAt = this.opts.now();
    this.onStateChange?.(from, next);
  }
}
