import { awaitWithSignal, throwIfAborted } from "./request-context.js";

interface Pending<T> {
  controller: AbortController;
  promise: Promise<T>;
  waiters: number;
}

/**
 * Share only the work in progress. Each caller owns its own wait and the
 * upstream request is cancelled only when its last consumer leaves.
 */
export class SharedRequests<T> {
  private readonly pending = new Map<string, Pending<T>>();

  async run(key: string, signal: AbortSignal | undefined, start: (signal: AbortSignal) => Promise<T>): Promise<T> {
    throwIfAborted(signal);
    let request = this.pending.get(key);
    if (!request) {
      const controller = new AbortController();
      const promise = Promise.resolve().then(() => start(controller.signal)).finally(() => {
        // A new caller can have replaced an abandoned, still-settling request.
        if (this.pending.get(key)?.controller === controller) this.pending.delete(key);
      });
      request = { controller, promise, waiters: 0 };
      this.pending.set(key, request);
    }

    request.waiters++;
    try {
      return await awaitWithSignal(request.promise, signal);
    } finally {
      request.waiters--;
      if (!request.waiters && this.pending.get(key) === request) {
        this.pending.delete(key);
        request.controller.abort();
      }
    }
  }
}
