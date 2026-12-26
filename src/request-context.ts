import { AsyncLocalStorage } from "node:async_hooks";
import type { ResultDelivery } from "./result-delivery.js";

/** Settings and cancellation belong to one MCP invocation, never the process. */
export interface RequestContext {
  signal?: AbortSignal;
  /** Absolute tool deadline in milliseconds, for planning mandatory waits. */
  deadlineAt?: number;
  timezone?: string;
  maxResponseChars?: number;
  /** Set by the registry only while an authorized mutation handler executes. */
  mutatingOperation?: boolean;
  /** Publisher and storage owned by the current server/session. */
  resultDelivery?: ResultDelivery;
  /** Set by Streamable HTTP when dispatching an existing session during drain. */
  drainingHttpSession?: boolean;
}

const requestContext = new AsyncLocalStorage<Readonly<RequestContext>>();
const EMPTY_CONTEXT: Readonly<RequestContext> = Object.freeze({});

export function getRequestContext(): Readonly<RequestContext> {
  return requestContext.getStore() ?? EMPTY_CONTEXT;
}

export function withRequestContext<T>(context: RequestContext, fn: () => T): T {
  return requestContext.run(Object.freeze({ ...getRequestContext(), ...context }), fn);
}

/** Compatibility for the old setters: changes only this async execution context. */
export function updateRequestContext(context: RequestContext): void {
  requestContext.enterWith(Object.freeze({ ...getRequestContext(), ...context }));
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Request cancelled", "AbortError");
}

/** Abort one waiter without cancelling a shared operation used by other callers. */
export function awaitWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  throwIfAborted(signal);
  return new Promise<T>((resolve, reject) => {
    const abort = (): void => reject(new DOMException("Request cancelled", "AbortError"));
    signal.addEventListener("abort", abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

export function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  throwIfAborted(signal);
  return new Promise<void>((resolve, reject) => {
    const abort = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      reject(new DOMException("Request cancelled", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", abort, { once: true });
  });
}
