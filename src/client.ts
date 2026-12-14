import https from "node:https";
import axios, { type AxiosAdapter, type AxiosInstance, type AxiosResponse } from "axios";

import type { ServiceTitanConfig } from "./config.js";
import { resolveServiceTitanRequest } from "./contracts/resolve-route.js";
import type { RuntimeOperation } from "./contracts/runtime-operations.js";
import { asApiError, ServiceTitanApiError, type RequestPhase } from "./api-error.js";
import { Cooldown, RequestGate } from "./request-limits.js";
import { SharedRequests } from "./shared-requests.js";
import { getRequestContext, throwIfAborted } from "./request-context.js";
import { buildParams } from "./utils.js";

export { ServiceTitanApiError } from "./api-error.js";
export { retryAfterMilliseconds } from "./request-limits.js";

const TOKEN_PATH = "/connect/token";
const TOKEN_EXPIRY_BUFFER_MS = 60_000;
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 32, maxFreeSockets: 10, timeout: 60_000 });

export const ENVIRONMENTS = {
  integration: { authUrl: "https://auth-integration.servicetitan.io", apiUrl: "https://api-integration.servicetitan.io" },
  production: { authUrl: "https://auth.servicetitan.io", apiUrl: "https://api.servicetitan.io" },
} as const;

export interface ClientRequestEvent {
  method: string;
  path: string;
  elapsedMs: number;
  attempts: number;
  status: number;
  phase?: RequestPhase;
  traceId?: string;
}

export interface ServiceTitanClientOptions {
  maxConcurrentRequests?: number;
  maxQueuedRequests?: number;
  /** Reject a longer server-requested wait without retrying early. */
  maxRetryDelayMs?: number;
  requestTimeoutMs?: number;
  authTimeoutMs?: number;
  onRequestComplete?: (event: ClientRequestEvent) => void;
  /** Test/embedding adapters; URLs and credentials remain config-owned. */
  adapter?: AxiosAdapter;
  authAdapter?: AxiosAdapter;
}

// ServiceTitan uses int64 IDs. Node's JSON reviver exposes the original
// token before two adjacent IDs can be mistaken for the same JS number.
function preserveListId(key: string, value: unknown, context?: { source?: string }): unknown {
  if (typeof value === "number" && !Number.isSafeInteger(value) && (key === "id" || key.endsWith("Id"))
      && context?.source && /^-?\d+$/.test(context.source)) return context.source;
  return value;
}

function parseListResponse(data: unknown): unknown {
  if (typeof data !== "string") return data;
  // Avoid a reviver walk over every field on ordinary pages. Like Axios's
  // default transform, leave non-JSON bodies for the caller to validate.
  try {
    return JSON.parse(data, /\d{16}/.test(data) ? preserveListId : undefined);
  } catch {
    return data;
  }
}

function positiveInteger(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
  return value;
}

interface TokenSnapshot {
  value: string;
  expiresAt: number;
}

interface ResourceRequest {
  method: string;
  path: string;
  body: unknown;
  params?: Record<string, unknown>;
  signal?: AbortSignal;
  mutation: boolean;
  attempts: number;
}

function isMutation(operation: RuntimeOperation): boolean {
  // Only this exact pinned operation reads data via POST. A caller cannot
  // designate an arbitrary mutation as safe by using a reporting prefix.
  if (operation.method === "GET") return false;
  const reportRead = operation.id === "ReportCategoryReports_GetData"
    && operation.document === "tenant-reporting-v2.json"
    && operation.method === "POST"
    && operation.fullPath === "/reporting/v2/tenant/{tenant}/report-category/{report_category}/reports/{reportId}/data";
  return !reportRead;
}

export class ServiceTitanClient {
  private readonly http: AxiosInstance;
  private readonly authUrl: string;
  private readonly gate: RequestGate;
  private readonly resourceCooldown: Cooldown;
  private readonly authCooldown: Cooldown;
  private readonly tokenRequests = new SharedRequests<TokenSnapshot>();
  private accessToken?: TokenSnapshot;
  private readonly counters = {
    requests: 0, failures: 0, resourceAttempts: 0, authAcquisitions: 0,
    retries401: 0, retries429: 0, authRetries429: 0,
  };

  constructor(
    private readonly config: ServiceTitanConfig,
    private readonly options: ServiceTitanClientOptions = {},
  ) {
    const environment = ENVIRONMENTS[config.environment];
    const maxDelay = positiveInteger(options.maxRetryDelayMs ?? 60_000, "maxRetryDelayMs");
    if (maxDelay > 300_000) throw new Error("maxRetryDelayMs cannot exceed 300000");
    this.resourceCooldown = new Cooldown("resource", maxDelay);
    this.authCooldown = new Cooldown("auth", maxDelay);
    this.authUrl = environment.authUrl;
    this.gate = new RequestGate(
      positiveInteger(options.maxConcurrentRequests ?? 8, "maxConcurrentRequests"),
      positiveInteger(options.maxQueuedRequests ?? 128, "maxQueuedRequests"),
    );
    this.http = axios.create({
      baseURL: environment.apiUrl,
      timeout: positiveInteger(options.requestTimeoutMs ?? 60_000, "requestTimeoutMs"),
      httpsAgent,
      ...(options.adapter ? { adapter: options.adapter } : {}),
    });
    positiveInteger(options.authTimeoutMs ?? 15_000, "authTimeoutMs");
  }

  /** Admission capacity for callers scheduling bounded groups of reads. */
  get maxConcurrentRequests(): number { return this.gate.limit; }

  // Infer the public fields from the snapshot. A private field's type is
  // erased from emitted declarations, so typeof this.counters loses the keys.
  getMetrics() {
    return { ...this.counters, activeRequests: this.gate.active, queuedRequests: this.gate.queued } as const;
  }

  get(path: string, params?: Record<string, unknown>): Promise<unknown> { return this.request("get", path, undefined, params); }
  post(path: string, body?: unknown, params?: Record<string, unknown>): Promise<unknown> { return this.request("post", path, body, params); }
  put(path: string, body?: unknown, params?: Record<string, unknown>): Promise<unknown> { return this.request("put", path, body, params); }
  patch(path: string, body?: unknown, params?: Record<string, unknown>): Promise<unknown> { return this.request("patch", path, body, params); }
  delete(path: string, params?: Record<string, unknown>): Promise<unknown> { return this.request("delete", path, undefined, params); }
  deleteWithBody(path: string, body?: unknown, params?: Record<string, unknown>): Promise<unknown> { return this.request("delete", path, body, params); }
  async ensureToken(): Promise<void> { await this.getAccessToken(getRequestContext().signal); }

  async prewarm(): Promise<void> {
    try { await this.ensureToken(); } catch { /* Startup remains available for diagnostics/recovery. */ }
  }

  private async request(method: string, path: string, body?: unknown, params?: Record<string, unknown>): Promise<unknown> {
    const resolved = resolveServiceTitanRequest(path, this.config.tenantId, method);
    const request: ResourceRequest = {
      method, path: resolved.path, body, signal: getRequestContext().signal,
      mutation: isMutation(resolved.operation), attempts: 0,
    };
    const started = Date.now();
    let status = 0;
    let failure: ServiceTitanApiError | undefined;
    this.counters.requests++;
    try {
      // Snapshot the top-level query once. Retries must use the original page.
      if (params) request.params = buildParams(params);
      const response = await this.send(request);
      status = response.status;
      return response.data;
    } catch (error) {
      // Dispatched failures were already classified at the resource boundary.
      // Admission and authentication failures have not sent a mutation.
      failure = error instanceof ServiceTitanApiError ? error : this.sanitize(error, request.path, "resource");
      status = failure.status;
      this.counters.failures++;
      throw failure;
    } finally {
      try {
        this.options.onRequestComplete?.({
          method, path: request.path, elapsedMs: Date.now() - started, attempts: request.attempts,
          status, phase: failure?.details.phase, traceId: failure?.details.traceId,
        });
      } catch { /* Observability callbacks must not change a business outcome. */ }
    }
  }

  private async send(request: ResourceRequest): Promise<AxiosResponse> {
    const { method, path, params, body, signal } = request;
    let refreshed = false;
    let rateRetried = false;
    for (;;) {
      const release = await this.gate.acquire(signal);
      try {
        await this.resourceCooldown.wait(path, signal);
        const token = await this.getAccessToken(signal);
        throwIfAborted(signal);
        request.attempts++;
        this.counters.resourceAttempts++;
        // Keep OAuth outside this catch. Only a resource response may cause
        // a resource retry or leave a mutation's outcome uncertain.
        try {
          return await this.http.request({
            method, url: path, params, data: body, signal,
            ...(method === "get" && params?.includeTotal === true ? { transformResponse: parseListResponse } : {}),
            headers: { Authorization: `Bearer ${token.value}`, "ST-App-Key": this.config.appKey },
          });
        } catch (error) {
          const response = axios.isAxiosError(error) ? error.response : undefined;
          if (response?.status === 401 && !refreshed) {
            // A delayed 401 must never invalidate a more recent token.
            if (this.accessToken === token) this.accessToken = undefined;
            refreshed = true;
            this.counters.retries401++;
            continue;
          }
          if (response?.status === 429 && this.resourceCooldown.record(response.headers?.["retry-after"], path, !rateRetried)) {
            rateRetried = true;
            this.counters.retries429++;
            continue;
          }
          throw this.sanitize(error, path, "resource", request.mutation, token.value);
        }
      } finally {
        release();
      }
    }
  }

  private async getAccessToken(signal?: AbortSignal): Promise<TokenSnapshot> {
    throwIfAborted(signal);
    if (this.accessToken && Date.now() < this.accessToken.expiresAt - TOKEN_EXPIRY_BUFFER_MS) return this.accessToken;
    return this.tokenRequests.run("access-token", signal, shared => this.fetchAccessToken(shared));
  }

  private async fetchAccessToken(signal: AbortSignal): Promise<TokenSnapshot> {
    const form = new URLSearchParams({
      grant_type: "client_credentials", client_id: this.config.clientId, client_secret: this.config.clientSecret,
    }).toString();
    for (let attempt = 0; ; attempt++) {
      await this.authCooldown.wait(TOKEN_PATH, signal);
      try {
        this.counters.authAcquisitions++;
        const response = await axios.post<{ access_token: string; expires_in: number }>(this.authUrl + TOKEN_PATH, form, {
          headers: { "Content-Type": "application/x-www-form-urlencoded" }, httpsAgent, signal,
          timeout: this.options.authTimeoutMs ?? 15_000,
          ...(this.options.authAdapter ? { adapter: this.options.authAdapter } : {}),
        });
        const value = response.data?.access_token;
        const expires = Number(response.data?.expires_in ?? 0);
        if (typeof value !== "string" || !value || !Number.isFinite(expires) || expires <= 0) {
          throw new Error("Invalid token response from ServiceTitan auth endpoint");
        }
        throwIfAborted(signal);
        this.accessToken = { value, expiresAt: Date.now() + expires * 1000 };
        return this.accessToken;
      } catch (error) {
        const response = axios.isAxiosError(error) ? error.response : undefined;
        if (response?.status === 429 && this.authCooldown.record(response.headers?.["retry-after"], TOKEN_PATH, attempt === 0)) {
          this.counters.authRetries429++;
          continue;
        }
        throw this.sanitize(error, TOKEN_PATH, "auth");
      }
    }
  }

  private sanitize(error: unknown, path: string, phase: RequestPhase, mutation = false, sentToken = ""): ServiceTitanApiError {
    return asApiError(error, path, phase, mutation, [
      this.config.clientSecret, this.config.appKey, sentToken, this.accessToken?.value ?? "",
    ]);
  }
}
