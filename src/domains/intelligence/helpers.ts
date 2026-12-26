import type { ServiceTitanClient } from "../../client.js";
import { isRecord } from "../../json.js";
import { PaginationIntegrityError, PaginationLimitError, readPages, type PagedResult } from "../../pagination.js";

const DEFAULT_MAX_PAGES = Number(process.env.ST_INTEL_MAX_PAGES) || 20;

export {
  ageInDaysAt, countWeekdaysInclusive, currentDateInTimezone, dayDiff,
  formatDateInTimezone, toBoundaryIso, toDateRange, toSingleDayRange,
} from "./calendar.js";
export { isRecord } from "../../json.js";
export { clearIntelCache, withIntelCache } from "./result-cache.js";

export function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function fetchWithWarning<T>(
  warnings: string[],
  label: string,
  fetcher: () => Promise<T>,
  fallback: T,
): Promise<T> {
  try {
    return await fetcher();
  } catch (error: unknown) {
    // An empty fallback would turn a corrupt invoice or payment page into
    // a convincing zero. Do not expose or cache a result built from it.
    if (error instanceof PaginationIntegrityError || error instanceof PaginationLimitError) throw error;
    warnings.push(`${label} unavailable: ${getErrorMessage(error)}`);
    return fallback;
  }
}

// A successful empty list or report is available. Only null denotes a failed read.
export function feedAvailability(source: object | null, requested = true) {
  if (!requested) return "notRequested";
  return source === null ? "unavailable" : "available";
}

/** Preserve the response keys while withholding all values that depend on a failed feed. */
export function feedMetrics<T extends object>(source: object | null, metrics: T) {
  return source === null ? Object.fromEntries(Object.keys(metrics).map(key => [key, null])) : metrics;
}

export type { PagedResult } from "../../pagination.js";

export function fetchAllPagesWithTotal<T>(
  client: ServiceTitanClient,
  path: string,
  params: Record<string, unknown>,
  maxPages = DEFAULT_MAX_PAGES,
): Promise<PagedResult<T>> {
  return readPages<T>(client, path, params, maxPages);
}

export async function fetchAllPages<T>(
  client: ServiceTitanClient,
  path: string,
  params: Record<string, unknown>,
  maxPages = DEFAULT_MAX_PAGES,
  _warnings?: string[],
): Promise<T[]> {
  return (await readPages<T>(client, path, params, maxPages)).data;
}

// Retain the historical entry points without reintroducing speculative reads.
export { fetchAllPages as fetchAllPagesBlind, fetchAllPages as fetchAllPagesParallel };

function parseNumberish(value: unknown): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }

  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  return 0;
}

export function round(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) {
    return 0;
  }

  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function safeDivide(
  numerator: number,
  denominator: number,
  defaultValue = 0,
): number {
  if (denominator === 0 || !Number.isFinite(denominator)) return defaultValue;
  const result = numerator / denominator;
  return Number.isFinite(result) ? result : defaultValue;
}

export function sumBy<T>(items: T[], mapper: (item: T) => number): number {
  return items.reduce((total, item) => total + parseNumberish(mapper(item)), 0);
}

export function toNumber(value: unknown): number {
  return parseNumberish(value);
}

// Match 7 and "7" without folding adjacent int64 identifiers together.
export function listId(value: unknown): number | string | null {
  if (typeof value === "string" && /^[1-9]\d*$/.test(value)) {
    const n = Number(value);
    return Number.isSafeInteger(n) ? n : value;
  }
  if (typeof value !== "number" || value <= 0) return null;
  if (!Number.isSafeInteger(value)) throw new Error("Unsafe numeric list ID");
  return value;
}

export function toText(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  return null;
}

export function toDate(value: unknown): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value;
  }

  if (typeof value !== "string" || value.trim().length === 0) {
    return null;
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function readPath(source: unknown, path: string): unknown {
  const parts = path.split(".");
  let current: unknown = source;

  for (const part of parts) {
    if (Array.isArray(current)) {
      const index = Number.parseInt(part, 10);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) {
        return undefined;
      }
      current = current[index];
      continue;
    }

    if (!isRecord(current)) {
      return undefined;
    }

    current = current[part];
  }

  return current;
}

export function firstValue(source: unknown, paths: string[]): unknown {
  for (const path of paths) {
    const value = readPath(source, path);
    if (value !== undefined && value !== null) {
      return value;
    }
  }

  return undefined;
}

export function normalizeStatus(source: unknown, extraPaths: string[] = []): string {
  const status = firstValue(source, [
    "status.name",
    "status.value",
    "status",
    "jobStatus",
    "appointmentStatus",
    "callStatus",
    ...extraPaths,
  ]);

  const statusText = toText(status);
  return statusText ? statusText.toLowerCase() : "";
}

export function formatCurrency(value: number): string {
  return round(value, 2).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}
