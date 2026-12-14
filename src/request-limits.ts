import { ServiceTitanApiError } from "./api-error.js";
import { sleepWithSignal, throwIfAborted } from "./request-context.js";

/** Retry-After is delta-seconds or an HTTP date; never permissively parse prefixes. */
export function retryAfterMilliseconds(value: unknown, now = Date.now()): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value * 1000;
  if (typeof value !== "string") return 1000;
  const text = value.trim();
  if (/^\d+$/.test(text)) {
    const seconds = Number(text);
    return Number.isFinite(seconds) ? seconds * 1000 : Number.POSITIVE_INFINITY;
  }
  // Only date-shaped values can enter Date.parse ("0"/"10oops" are not dates).
  if (/^[A-Za-z]{3},/.test(text)) {
    const date = Date.parse(text);
    if (Number.isFinite(date)) return Math.max(0, date - now);
  }
  return 1000;
}

/** OAuth and resource traffic have independent provider cooldowns. */
export class Cooldown {
  private until = 0;

  constructor(
    private readonly phase: "auth" | "resource",
    private readonly maxDelayMs: number,
  ) {}

  /** Even the last allowed attempt must postpone subsequent requests. */
  record(retryAfter: unknown, path: string, canRetry: boolean): boolean {
    const delay = retryAfterMilliseconds(retryAfter);
    const until = Math.min(Number.MAX_SAFE_INTEGER, Date.now() + delay);
    this.until = Math.max(this.until, until);
    if (canRetry) this.checkBudget(delay, path);
    return canRetry;
  }

  async wait(path: string, signal?: AbortSignal): Promise<void> {
    for (;;) {
      throwIfAborted(signal);
      const remaining = this.until - Date.now();
      if (remaining <= 0) return;
      this.checkBudget(remaining, path);
      await sleepWithSignal(remaining, signal);
      // A concurrent response may have extended this cooldown.
    }
  }

  private checkBudget(delay: number, path: string): void {
    if (delay <= this.maxDelayMs) return;
    throw new ServiceTitanApiError(429,
      "ServiceTitan requested a retry delay beyond this request's wait budget; no early retry was made.",
      path, {
        phase: this.phase,
        code: "RETRY_DELAY_EXCEEDED",
        retryAfterMs: Number.isFinite(delay) ? delay : undefined,
        retryable: true,
      });
  }
}

type Release = () => void;

/** FIFO admission with removable waiters. Cancellation never claims a slot. */
export class RequestGate {
  private readonly waiting = new Set<() => void>();
  private inUse = 0;

  constructor(private readonly limit: number, private readonly maxQueued: number) {}

  get active(): number { return this.inUse; }
  get queued(): number { return this.waiting.size; }

  async acquire(signal?: AbortSignal): Promise<Release> {
    throwIfAborted(signal);
    if (this.inUse < this.limit) {
      this.inUse++;
      return this.release;
    }
    if (this.queued >= this.maxQueued) {
      throw new ServiceTitanApiError(0, "Request queue is full; retry after current requests finish.", "", {
        phase: "queue", code: "QUEUE_FULL", retryable: true,
      });
    }
    return new Promise<Release>((resolve, reject) => {
      const grant = () => {
        signal?.removeEventListener("abort", cancel);
        resolve(this.release);
      };
      const cancel = () => {
        this.waiting.delete(grant);
        reject(new DOMException("Request cancelled", "AbortError"));
      };
      this.waiting.add(grant);
      signal?.addEventListener("abort", cancel, { once: true });
    });
  }

  private readonly release = (): void => {
    const next = this.waiting.values().next().value;
    if (next) {
      // Transfer the occupied slot directly to the oldest remaining waiter.
      this.waiting.delete(next);
      next();
    } else {
      this.inUse--;
    }
  };
}
