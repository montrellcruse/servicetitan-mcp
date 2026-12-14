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
  let totalCount: number | undefined;
  for (let page = 1; page <= maxPages; page++) {
    throwIfAborted(signal);
    const response = await client.get(path, { ...query, page, pageSize: PAGE_SIZE, includeTotal: true });
    throwIfAborted(signal);

    const envelope = isRecord(response) ? response : undefined;
    const items = envelope ? envelope.data : response;
    const hasMore = envelope?.hasMore;
    if (!Array.isArray(items) || (hasMore !== undefined && typeof hasMore !== "boolean")) {
      throw new Error(`Malformed paginated response from ${path}; invalid data array or hasMore flag`);
    }
    if (envelope?.page !== undefined && envelope.page !== page) {
      throw new Error(`Malformed paginated response from ${path}; invalid page number, expected ${page}`);
    }
    if (hasMore && items.length === 0) {
      throw new Error(`Pagination returned an empty page with hasMore=true for ${path}; refusing to return incomplete data`);
    }
    if (page === 1 && typeof envelope?.totalCount === "number") totalCount = envelope.totalCount;
    for (const item of items) data.push(item);
    if (!hasMore) return { data, totalCount };
  }
  throw new PaginationLimitError(`Pagination exceeded ${maxPages} pages for ${path}; refusing to return incomplete analytics`);
}
