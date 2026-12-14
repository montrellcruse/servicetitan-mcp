import type { ServiceTitanClient } from "./client.js";
import { isRecord } from "./json.js";
import { PaginationLimitError, readPages } from "./pagination.js";
import { ReferenceData, normalizedName, type ReferenceType } from "./reference-data.js";
import { getRequestContext, throwIfAborted } from "./request-context.js";

export type { GenericRecord } from "./reference-data.js";

const DEFAULT_TTL_MS = 30 * 60 * 1000;
const MAX_PAGES = 50;

interface CacheLogger {
  warn(message: string, context?: Record<string, unknown>): void;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

function assertPositiveTtl(ttlMs: number): void {
  if (!Number.isFinite(ttlMs) || ttlMs <= 0) {
    throw new Error(`ttlMs must be a positive number. Received: ${ttlMs}`);
  }
}

export class TtlCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private nextExpiry = Infinity;

  constructor(
    private readonly ttlMs: number = DEFAULT_TTL_MS,
    private readonly maxEntries = Infinity,
  ) {
    assertPositiveTtl(ttlMs);
    if (maxEntries !== Infinity && (!Number.isSafeInteger(maxEntries) || maxEntries <= 0)) {
      throw new Error("maxEntries must be a positive integer");
    }
  }

  private liveEntry(key: string, now: number): CacheEntry<T> | undefined {
    const entry = this.store.get(key);
    if (entry && entry.expiresAt <= now) {
      this.store.delete(key);
      return undefined;
    }
    return entry;
  }

  get(key: string, now = Date.now()): T | undefined {
    return this.liveEntry(key, now)?.value;
  }

  has(key: string, now = Date.now()): boolean {
    return this.liveEntry(key, now) !== undefined;
  }

  set(key: string, value: T, ttlMs: number = this.ttlMs, now = Date.now()): void {
    assertPositiveTtl(ttlMs);
    this.store.delete(key);
    // Reclaim large report pages on the next write after expiry. A deletion
    // can make this check early, but never late. Reads remain constant time.
    if (now >= this.nextExpiry) {
      this.nextExpiry = Infinity;
      for (const [id, entry] of this.store) {
        if (entry.expiresAt <= now) this.store.delete(id);
        else this.nextExpiry = Math.min(this.nextExpiry, entry.expiresAt);
      }
    }
    if (this.store.size >= this.maxEntries) this.store.delete(this.store.keys().next().value!);
    const expiresAt = now + ttlMs;
    this.nextExpiry = Math.min(this.nextExpiry, expiresAt);
    this.store.set(key, { value, expiresAt });
  }

  clear(): void {
    this.store.clear();
    this.nextExpiry = Infinity;
  }
}

async function fetchReferenceData(
  client: ServiceTitanClient,
  type: ReferenceType,
  logger: CacheLogger,
): Promise<ReferenceData> {
  const path = `/tenant/{tenant}/${type}`;
  try {
    const { data } = await readPages<unknown>(client, path, { active: "Any" }, MAX_PAGES);
    if (!data.every(isRecord)) {
      throw new Error(`Invalid reference data for ${path}; refusing to cache incomplete data`);
    }
    return new ReferenceData(data);
  } catch (error) {
    if (!(error instanceof PaginationLimitError)) throw error;
    logger.warn("Reference data cache truncated at max pages, some records may be missing", {
      maxPages: MAX_PAGES, endpoint: path,
    });
    throw new Error(`Reference data pagination exceeded ${MAX_PAGES} pages for ${path}; refusing to cache incomplete data`);
  }
}

interface ClientState {
  cache: TtlCache<ReferenceData>;
  inFlight: Map<ReferenceType, Promise<ReferenceData>>;
}

export class ReferenceDataCache {
  private clientStates = new WeakMap<ServiceTitanClient, ClientState>();

  constructor(
    private readonly ttlMs: number = DEFAULT_TTL_MS,
    private readonly logger: CacheLogger = console,
  ) {}

  clear(): void {
    this.clientStates = new WeakMap();
  }

  async getTechnicians(client: ServiceTitanClient, ttlMs?: number) {
    return (await this.getOrLoad(client, "technicians", ttlMs)).records;
  }

  async getBusinessUnits(client: ServiceTitanClient, ttlMs?: number) {
    return (await this.getOrLoad(client, "business-units", ttlMs)).records;
  }

  async getPaymentTypes(client: ServiceTitanClient, ttlMs?: number) {
    return (await this.getOrLoad(client, "payment-types", ttlMs)).records;
  }

  async getMembershipTypes(client: ServiceTitanClient, ttlMs?: number) {
    return (await this.getOrLoad(client, "membership-types", ttlMs)).records;
  }

  async getTechnicianName(client: ServiceTitanClient, id: number) {
    return (await this.getOrLoad(client, "technicians")).technicianName(id);
  }

  async getBusinessUnitName(client: ServiceTitanClient, id: number) {
    return (await this.getOrLoad(client, "business-units")).businessUnitName(id);
  }

  async findTechniciansByName(client: ServiceTitanClient, name: string) {
    const query = normalizedName(name);
    if (!query) return [];
    return (await this.getOrLoad(client, "technicians")).findTechnicians(query);
  }

  async lookup(client: ServiceTitanClient, type: ReferenceType, search?: string) {
    return (await this.getOrLoad(client, type)).lookup(search);
  }

  private async getOrLoad(client: ServiceTitanClient, type: ReferenceType, ttlMs?: number): Promise<ReferenceData> {
    const { signal } = getRequestContext();
    throwIfAborted(signal);
    let state = this.clientStates.get(client);
    if (!state) {
      state = { cache: new TtlCache(this.ttlMs), inFlight: new Map() };
      this.clientStates.set(client, state);
    }

    const cached = state.cache.get(type);
    if (cached) return cached;
    // An abortable fetch inherits its caller's signal. Never couple the
    // cancellation or deadline of two independent MCP calls.
    const pending = !signal && state.inFlight.get(type);
    if (pending) return pending;

    const request = fetchReferenceData(client, type, this.logger);
    if (!signal) state.inFlight.set(type, request);
    try {
      const data = await request;
      throwIfAborted(signal);
      state.cache.set(type, data, ttlMs);
      return data;
    } finally {
      if (!signal) state.inFlight.delete(type);
    }
  }
}

export const referenceCache = new ReferenceDataCache();
