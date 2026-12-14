import { createHash } from "node:crypto";
import { TtlCache } from "../../cache.js";
import type { ServiceTitanClient } from "../../client.js";
import { isRecord, stableJson } from "../../json.js";
import { getRequestContext, throwIfAborted } from "../../request-context.js";

const FALLBACK_TTL_MS = 5 * 60_000;
const DEFAULT_TTL_MS = Number(process.env.ST_INTEL_CACHE_TTL_MS) || FALLBACK_TTL_MS;
const MAX_ENTRIES = 256;

interface Results {
  cache: TtlCache<unknown>;
  pending: Map<string, Promise<unknown>>;
}

const standalone = {};
let clients = new WeakMap<object, Results>();

function resultsFor(client?: ServiceTitanClient): Results {
  const scope = client ?? standalone;
  let results = clients.get(scope);
  if (!results) {
    results = { cache: new TtlCache(FALLBACK_TTL_MS, MAX_ENTRIES), pending: new Map() };
    clients.set(scope, results);
  }
  return results;
}

function incomplete(value: unknown): boolean {
  return isRecord(value) && (Array.isArray(value._warnings) || value.complete === false
    || value.retrievalTool === "st_result_read");
}

function cacheable(result: unknown): boolean {
  if (!isRecord(result)) return true;
  if (result.isError === true || incomplete(result) || incomplete(result.structuredContent)) return false;
  if (!Array.isArray(result.content)) return true;
  for (const block of result.content) {
    if (!isRecord(block) || typeof block.text !== "string") continue;
    try {
      if (incomplete(JSON.parse(block.text))) return false;
    } catch { /* Plain text has no JSON completeness markers. */ }
  }
  return true;
}

/** Only share completed, inline responses between sessions on the same client. */
export async function withIntelCache<T>(
  toolName: string,
  args: unknown,
  load: () => Promise<T>,
  ttlMs: number = DEFAULT_TTL_MS,
  client?: ServiceTitanClient,
): Promise<T> {
  const { signal, resultDelivery, timezone = "UTC", maxResponseChars } = getRequestContext();
  throwIfAborted(signal);
  const { cache, pending } = resultsFor(client);
  const input = stableJson([toolName, args, timezone, maxResponseChars]);
  const key = createHash("sha256").update(input).digest("hex");
  const cached = cache.get(key);
  if (cached !== undefined) return cached as T;

  // Unlike raw report pages, the final response can contain a session-owned
  // handle. Also keep the loader's inherited deadline local to that invocation.
  const share = !signal && !resultDelivery;
  const existing = share && pending.get(key);
  if (existing) return existing as Promise<T>;

  const request = load();
  if (share && pending.size < MAX_ENTRIES) pending.set(key, request);
  try {
    const result = await request;
    throwIfAborted(signal);
    if (ttlMs > 0 && Number.isFinite(ttlMs) && cacheable(result)) cache.set(key, result, ttlMs);
    return result;
  } finally {
    if (share && pending.get(key) === request) pending.delete(key);
  }
}

export function clearIntelCache(): void {
  clients = new WeakMap();
}
