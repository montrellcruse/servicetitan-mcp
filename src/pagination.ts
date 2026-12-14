import type { ServiceTitanClient } from "./client.js";
import { isRecord } from "./json.js";
import { getRequestContext, throwIfAborted } from "./request-context.js";
import { buildParams } from "./utils.js";

const PAGE_SIZE = 500;

export interface PagedResult<T> {
  data: T[];
  totalCount?: number;
}

export class PaginationLimitError extends Error {}

/** A contradictory list is not an empty or temporarily unavailable feed. */
export class PaginationIntegrityError extends Error {
  constructor(path: string, reason: string) {
    super(`Malformed paginated response from ${path}; ${reason}`);
  }
}

/** Ordinary list endpoints may return a bare array or a data envelope. Fetch
 * the next page only when requested, and never expose an incomplete result. */
export async function readPages<T>(
  client: ServiceTitanClient,
  path: string,
  filters: Record<string, unknown>,
  maxPages: number,
): Promise<PagedResult<T>> {
  if (!Number.isSafeInteger(maxPages) || maxPages < 1) throw new Error("maxPages must be a positive integer");
  const { signal } = getRequestContext();
  const query = buildParams(filters);
  const data: T[] = [];
  // A call's outer ID may be a job ID shared by multiple lead calls.
  // Call consumers check the canonical call identity instead.
  const ids = path.endsWith("/calls") ? undefined : new Set<string>();
  let pageSize: number | undefined;
  let firstPageRows = 0;
  let totalCount: number | undefined;
  for (let page = 1; page <= maxPages; page++) {
    throwIfAborted(signal);
    const response = await client.get(path, { ...query, page, pageSize: PAGE_SIZE, includeTotal: true });
    throwIfAborted(signal);

    const envelope = isRecord(response) ? response : undefined;
    const items = envelope ? envelope.data : response;
    const hasMore = envelope?.hasMore;
    if (!Array.isArray(items) || (envelope && typeof hasMore !== "boolean")) {
      throw new PaginationIntegrityError(path, "invalid data array or hasMore flag");
    }
    if (envelope?.page !== undefined && envelope.page !== page) {
      throw new PaginationIntegrityError(path, `invalid page number, expected ${page}`);
    }
    if (page > 1 && !envelope) {
      throw new PaginationIntegrityError(path, "missing continuation envelope");
    }
    const size = envelope?.pageSize;
    if ((size !== undefined && (typeof size !== "number" || !Number.isSafeInteger(size) || size < 1 || items.length > size))
        || (envelope && items.length > PAGE_SIZE)) {
      throw new PaginationIntegrityError(path, "invalid page size or too many rows");
    }
    if (items.length === 0 && (hasMore || page > 1)) {
      throw new PaginationIntegrityError(path, hasMore ? "empty page with hasMore=true" : "empty continuation page");
    }
    const total = envelope?.totalCount;
    if (total != null) {
      if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 0) {
        throw new PaginationIntegrityError(path, "invalid totalCount");
      }
      if (totalCount !== undefined && total !== totalCount) {
        throw new PaginationIntegrityError(path, "totalCount changed between pages");
      }
      totalCount = total;
    }
    const count = data.length + items.length;
    if (totalCount !== undefined && (hasMore ? count >= totalCount : count !== totalCount)) {
      throw new PaginationIntegrityError(path, `row count ${count} and hasMore=${hasMore} disagree with totalCount ${totalCount}`);
    }
    // A stable server cap is fine. Changing the stride can silently skip
    // rows. When both metadata fields are absent, use the first page as
    // the only available size check; only the final page can be shorter.
    if (page === 1) {
      pageSize = size;
      firstPageRows = items.length;
    }
    const stride = pageSize ?? (totalCount === undefined ? firstPageRows : undefined);
    if (size !== pageSize || (stride !== undefined && (hasMore ? items.length !== stride : items.length > stride))) {
      throw new PaginationIntegrityError(path, "inconsistent page size or short nonfinal page");
    }
    for (const item of items) {
      if (!isRecord(item)) throw new PaginationIntegrityError(path, "invalid record");
      if (ids && (typeof item.id === "number" || typeof item.id === "string")) {
        // A custom adapter may already have rounded an int64. Its original
        // identity cannot be inferred from the resulting JS number.
        if (typeof item.id === "number" && Math.abs(item.id) > Number.MAX_SAFE_INTEGER) {
          throw new PaginationIntegrityError(path, "unsafe numeric ID; supply the exact ID as a string");
        }
        const id = String(item.id);
        if (ids.has(id)) throw new PaginationIntegrityError(path, "repeated record ID");
        ids.add(id);
      }
      data.push(item as T);
    }
    if (!hasMore) return { data, totalCount };
  }
  throw new PaginationLimitError(`Pagination exceeded ${maxPages} pages for ${path}; refusing to return incomplete analytics`);
}
