import { randomUUID } from "node:crypto";

import { redactSensitiveText } from "./audit.js";
import { isPlainObject } from "./json.js";
import { getRequestContext, updateRequestContext } from "./request-context.js";
import { shapeResponse } from "./response-shaping.js";
import { localTimestamp } from "./timezone.js";
import type { ToolResponse } from "./types.js";

export const DEFAULT_MAX_RESPONSE_CHARS = 100_000;
/** A smaller budget cannot reliably carry an explicit MCP error envelope. */
export const MIN_RESPONSE_CHARS = 256;

const ISO_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** @deprecated Scope configuration with withRequestContext at the server boundary. */
export function setMaxResponseChars(value: number): void {
  validateResponseBudget(value);
  updateRequestContext({ maxResponseChars: value });
}

export function validateResponseBudget(value: number): void {
  if (!Number.isSafeInteger(value) || value < MIN_RESPONSE_CHARS) {
    throw new Error(`maxResponseChars must be an integer of at least ${MIN_RESPONSE_CHARS}. Received: ${value}`);
  }
}

/** @deprecated Scope configuration with withRequestContext at the server boundary. */
export function setDisplayTimezone(timezone: string): void {
  const normalized = timezone.trim() || "UTC";
  new Intl.DateTimeFormat("en-US", { timeZone: normalized });
  updateRequestContext({ timezone: normalized });
}

// Fields like startUtc must stay in UTC even in a localized response.
const UTC_SUFFIXED_KEY = /(^|[a-z0-9_])utc\b/i;
type PreserveTimestamp = (key: string | undefined, value: string) => boolean;

export function convertTimestampsToLocal(
  data: unknown,
  timezone: string,
  parentKey?: string,
  preserveTimestamp?: PreserveTimestamp,
): unknown {
  if (timezone.trim().toUpperCase() === "UTC") return data;

  function visit(value: unknown, key?: string): unknown {
    if (typeof value === "string") {
      if (!ISO_TIMESTAMP_PATTERN.test(value) || (key && UTC_SUFFIXED_KEY.test(key))) return value;
      return preserveTimestamp?.(key, value) ? value : localTimestamp(value, timezone);
    }
    if (Array.isArray(value)) return value.map(item => visit(item, key));
    if (!isPlainObject(value)) return value;

    // Spread defines own properties, including a literal "__proto__" key.
    const copy = { ...value };
    for (const name of Object.keys(copy)) copy[name] = visit(copy[name], name);
    return copy;
  }

  return visit(data, parentKey);
}

function responseEnvelope(payload: Record<string, unknown>, isError = false, compact = false): ToolResponse {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, compact ? undefined : 2) }],
    structuredContent: payload,
    ...(isError ? { isError: true } : {}),
  };
}

function responseBudget(): number {
  const value = getRequestContext().maxResponseChars ?? DEFAULT_MAX_RESPONSE_CHARS;
  validateResponseBudget(value);
  return value;
}

function fitsBudget(response: ToolResponse, limit: number): boolean {
  return JSON.stringify(response).length <= limit;
}

function splitsSurrogatePair(text: string, offset: number): boolean {
  const before = text.charCodeAt(offset - 1);
  const after = text.charCodeAt(offset);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
}

const MAX_STORED_RESULTS = 4;
const MAX_STORED_BYTES = 4_000_000;
const RESULT_LIFETIME_MS = 300_000;

interface StoredResult {
  text: string;
  bytes: number;
  expiresAt: number;
  expiryTimer: NodeJS.Timeout;
}

export interface ResultChunk extends Record<string, unknown> {
  text: string;
  nextOffset: number | null;
}

export function toolResultChunk(chunk: ResultChunk): ToolResponse {
  return responseEnvelope(chunk);
}

// nextOffset is present twice. Reserve space for the largest possible offset
// (the UTF-8 byte limit also bounds the number of UTF-16 code units).
const CHUNK_OVERHEAD = JSON.stringify(toolResultChunk({ text: "", nextOffset: MAX_STORED_BYTES })).length;

function chunkEnd(text: string, offset: number, limit: number): number {
  let remaining = limit - CHUNK_OVERHEAD;
  let end = offset;
  while (end < text.length && remaining >= 2) {
    const code = text.codePointAt(end)!;
    const width = code > 0xffff ? 2 : 1;
    // structuredContent escapes the chunk once, and the JSON inside content
    // is escaped a second time. A quote or backslash costs 2 + 4 characters.
    let cost = 2 * width;
    if (code === 0x22 || code === 0x5c) cost = 6;
    // Raw controls and lone surrogates are already escaped in JSON.stringify
    // output. Also bound arbitrary strings supplied directly to publish().
    else if (code < 0x20 || (code >= 0xd800 && code <= 0xdfff)) cost = 6 + 7;
    if (cost > remaining) break;
    remaining -= cost;
    end += width;
  }
  if (remaining < 0 || (end === offset && end < text.length)) {
    throw new Error("Response budget cannot deliver a result chunk");
  }
  return end;
}

/** Owns the serialized results published within one MCP session. */
export class ResultDelivery {
  private readonly results = new Map<string, StoredResult>();
  private closed = false;

  publish(text: string, limit: number, mutatingOperation: boolean): ToolResponse | undefined {
    if (this.closed) return undefined;
    const bytes = Buffer.byteLength(text);
    if (bytes > MAX_STORED_BYTES) return undefined;

    const resultId = randomUUID();
    const now = Date.now();
    const expiresAt = now + RESULT_LIFETIME_MS;
    const response = responseEnvelope({
      resultId,
      retrievalTool: "st_result_read",
      totalChars: text.length,
      expiresAt: new Date(expiresAt).toISOString(),
      delivery: "stored",
      complete: false,
      ...(mutatingOperation ? { mutationCompleted: true, retryable: false } : {}),
    });
    if (!fitsBudget(response, limit)) return undefined;

    // Only a deliverable handle can change what the session keeps.
    const expiryTimer = setTimeout(() => this.results.delete(resultId), RESULT_LIFETIME_MS).unref();
    let usedBytes = 0;
    for (const [id, result] of this.results) {
      if (result.expiresAt <= now) this.remove(id, result);
      else usedBytes += result.bytes;
    }
    for (const [id, result] of this.results) {
      if (this.results.size < MAX_STORED_RESULTS && usedBytes + bytes <= MAX_STORED_BYTES) break;
      this.remove(id, result);
      usedBytes -= result.bytes;
    }
    this.results.set(resultId, { text, bytes, expiresAt, expiryTimer });
    return response;
  }

  read(resultId: string, offset: number, limit: number): ResultChunk {
    const result = this.results.get(resultId);
    if (!result || result.expiresAt <= Date.now()) {
      if (result) this.remove(resultId, result);
      throw new Error("Result is unavailable or expired. Inspect with a read. Do not repeat a completed mutation.");
    }
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > result.text.length || splitsSurrogatePair(result.text, offset)) {
      throw new Error("Invalid result offset");
    }

    const end = chunkEnd(result.text, offset, limit);
    return { text: result.text.slice(offset, end), nextOffset: end < result.text.length ? end : null };
  }

  close(): void {
    this.closed = true;
    for (const [id, result] of this.results) this.remove(id, result);
  }

  private remove(resultId: string, result: StoredResult): void {
    clearTimeout(result.expiryTimer);
    this.results.delete(resultId);
  }
}

type DeliveryErrorCode = "RESPONSE_TOO_LARGE" | "INVALID_RESPONSE";
const deliveryFailures = new WeakMap<ToolResponse, Readonly<{ code: DeliveryErrorCode; mutationCompleted: boolean }>>();

/** Internal provenance: upstream error codes alone cannot prove mutation success. */
export function getResponseDeliveryFailure(response: ToolResponse) {
  return deliveryFailures.get(response);
}

function deliveryFailure(response: ToolResponse, code: DeliveryErrorCode): ToolResponse {
  deliveryFailures.set(response, Object.freeze({ code, mutationCompleted: getRequestContext().mutatingOperation === true }));
  return response;
}

function completedMutationDeliveryError(code: DeliveryErrorCode, limit: number): ToolResponse {
  const error = { code, mutationCompleted: true, retryable: false };
  const detailed = responseEnvelope({ error: {
    ...error, message: "The mutation completed, but its result could not be delivered. Do not repeat the mutation; inspect its result with a read operation.",
  } }, true);
  // Compact text preserves both safety flags within the minimum 256-character
  // envelope budget; no upstream records or misleading read-retry advice remain.
  return fitsBudget(detailed, limit) ? detailed : responseEnvelope({ error }, true, true);
}

function oversizedRead(payload: Record<string, unknown>, originalSize: number, limit: number): ToolResponse {
  const pagination: Record<string, unknown> = {};
  for (const key of ["page", "pageSize", "totalCount", "hasMore", "continueFrom", "nextPageToken", "paginationToken"]) {
    if (payload[key] !== undefined) pagination[key] = payload[key];
  }
  const pageSize = typeof payload.pageSize === "number" ? payload.pageSize : undefined;
  const isExport = typeof payload.continueFrom === "string";
  const retrieval = isExport
    ? { instruction: "This export batch was not delivered. Repeat from the ORIGINAL input cursor with a larger response budget or a bulk-data client; do not advance to continueFrom.", cursorUnsafeToAdvance: true }
    : pageSize !== undefined && pageSize > 1
      ? { instruction: "Retry the same page with a smaller pageSize; no records from this page were delivered.", page: payload.page, pageSize: Math.max(1, Math.floor(pageSize * limit / originalSize * 0.8)) }
      : { instruction: "No records were delivered. Narrow the query, request less detail, or increase the response budget. A single record may exceed the budget." };
  const detailed = responseEnvelope({
    error: { code: "RESPONSE_TOO_LARGE", message: "Response unavailable within the configured budget.", originalSize, limit },
    complete: false,
    ...(Object.keys(pagination).length ? { upstreamPagination: pagination } : {}),
    ...(payload._warnings !== undefined ? { _warnings: payload._warnings } : {}),
    retrieval,
  }, true);
  if (fitsBudget(detailed, limit)) return detailed;
  // Metadata or a long cursor can exceed even the error budget. Never return a
  // partial record or an apparently successful cursor that skips omitted data.
  const compact = responseEnvelope({ error: { code: "RESPONSE_TOO_LARGE", message: "No data delivered. Narrow the query or raise the response budget." } }, true);
  if (fitsBudget(compact, limit)) return compact;
  return responseEnvelope({ error: { code: "RESPONSE_TOO_LARGE" } }, true);
}

// The text is already valid, pretty-printed JSON. Escaping it can at most
// double its length, and the compact structured copy cannot be longer.
const INLINE_OVERHEAD = JSON.stringify(responseEnvelope({})).length;

function deliverPayload(
  payload: Record<string, unknown>,
  limit: number,
): ToolResponse {
  const { resultDelivery, signal, mutatingOperation } = getRequestContext();
  const serialized = JSON.stringify(payload);
  // A custom toJSON can turn an object into an array or a scalar. MCP requires
  // an object for structuredContent, including when the JSON is stored.
  const compact = serialized.startsWith("{") ? serialized : `{"data":${serialized}}`;
  let inline: ToolResponse | undefined;
  let originalSize: number | undefined;

  // Both representations must fit. A clearly oversized result can go directly
  // to storage without parsing it, pretty-printing it or building the envelope.
  if (2 * compact.length <= limit) {
    inline = responseEnvelope(JSON.parse(compact));
    if (INLINE_OVERHEAD + 3 * inline.content[0].text.length <= limit) return inline;
    originalSize = JSON.stringify(inline).length;
    if (originalSize <= limit) return inline;
  }

  if (resultDelivery && !signal?.aborted) {
    try {
      const stored = resultDelivery.publish(compact, limit, mutatingOperation === true);
      if (stored) return stored;
    } catch { /* Keep the explicit unavailable fallback if storage fails. */ }
  }

  if (mutatingOperation) {
    return deliveryFailure(completedMutationDeliveryError("RESPONSE_TOO_LARGE", limit), "RESPONSE_TOO_LARGE");
  }
  // Only undeliverable reads need exact size and upstream pagination metadata.
  inline ??= responseEnvelope(JSON.parse(compact));
  originalSize ??= JSON.stringify(inline).length;
  return deliveryFailure(oversizedRead(inline.structuredContent!, originalSize, limit), "RESPONSE_TOO_LARGE");
}

export function toolResult(
  data: unknown,
  options?: { shape?: boolean; timezone?: string; preserveTimestamp?: PreserveTimestamp },
): ToolResponse {
  const limit = responseBudget();
  try {
    const shaped = options?.shape ? shapeResponse(data) : data;
    const timezone = options?.timezone ?? getRequestContext().timezone ?? "UTC";
    const converted = convertTimestampsToLocal(shaped, timezone, undefined, options?.preserveTimestamp);
    return deliverPayload(isPlainObject(converted) ? converted : { data: converted ?? null }, limit);
  } catch {
    if (getRequestContext().mutatingOperation) {
      return deliveryFailure(completedMutationDeliveryError("INVALID_RESPONSE", limit), "INVALID_RESPONSE");
    }
    const error = responseEnvelope({ error: { code: "INVALID_RESPONSE", message: "Response could not be represented as JSON." } }, true);
    return deliveryFailure(fitsBudget(error, limit) ? error : responseEnvelope({ error: { code: "INVALID_RESPONSE" } }, true), "INVALID_RESPONSE");
  }
}

/** Preserve useful API diagnostics without ever serializing Axios config/body. */
function errorPayload(error: unknown, fallbackCode: string): Record<string, unknown> {
  const message = typeof error === "string" ? error : error instanceof Error ? error.message : "Tool execution failed";
  const payload: Record<string, unknown> = { code: fallbackCode, message: redactSensitiveText(message) };
  // Avoid a runtime dependency on client.ts (the client itself imports utils).
  // Only the known API error shape is considered, and every field is validated.
  if (!(error instanceof Error) || error.name !== "ServiceTitanApiError") return payload;
  const apiError = error as Error & { status?: unknown; path?: unknown; details?: unknown };
  if (typeof apiError.status === "number" && Number.isInteger(apiError.status) && apiError.status >= 0 && apiError.status <= 599) payload.status = apiError.status;
  if (typeof apiError.path === "string" && /^\/[A-Za-z0-9{}_~./-]{0,1000}$/.test(apiError.path)) payload.path = redactSensitiveText(apiError.path);
  if (!isPlainObject(apiError.details)) return payload;
  const details = apiError.details;
  if (typeof details.code === "string" && /^[A-Z0-9_]{1,80}$/.test(details.code)) payload.code = details.code;
  if (typeof details.phase === "string" && ["auth", "resource", "queue"].includes(details.phase)) payload.phase = details.phase;
  if (typeof details.traceId === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(details.traceId)) payload.traceId = details.traceId;
  if (typeof details.retryAfterMs === "number" && Number.isFinite(details.retryAfterMs) && details.retryAfterMs >= 0) payload.retryAfterMs = details.retryAfterMs;
  for (const flag of ["retryable", "outcomeUnknown"]) if (typeof details[flag] === "boolean") payload[flag] = details[flag];
  // An uncertain business outcome always requires verification before another
  // attempt, including errors supplied by embedders or older clients.
  if (payload.outcomeUnknown === true) payload.retryable = false;
  return payload;
}

export function toolError(error: unknown, code = "REQUEST_FAILED"): ToolResponse {
  const limit = responseBudget();
  const payload = errorPayload(error, code);
  const response = responseEnvelope({ error: payload }, true);
  if (fitsBudget(response, limit)) return response;
  // Uncertain writes keep their essential safety meaning even at the minimum
  // budget instead of degrading to a generic error that invites a replay.
  if (payload.outcomeUnknown === true) {
    const uncertain = responseEnvelope({ error: { code: "OUTCOME_UNKNOWN", outcomeUnknown: true, retryable: false } }, true, true);
    if (fitsBudget(uncertain, limit)) return uncertain;
  }
  const compact = responseEnvelope({ error: { code, message: "Request failed; error details exceed the response budget." } }, true);
  return fitsBudget(compact, limit) ? compact : responseEnvelope({ error: { code: "REQUEST_FAILED" } }, true);
}
