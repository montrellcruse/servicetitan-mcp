import { describe, expect, it, vi } from "vitest";
import type { ServiceTitanClient } from "../src/client.js";
import { PaginationLimitError, readPages } from "../src/pagination.js";
import { withRequestContext } from "../src/request-context.js";

const path = "/tenant/{tenant}/jobs";
const client = (get: ReturnType<typeof vi.fn>) => ({ get }) as unknown as ServiceTitanClient;

describe("bounded list pagination", () => {
  it("preserves filters, first-page totals and page order", async () => {
    const get = vi.fn()
      .mockResolvedValueOnce({ page: 1, data: [{ id: 1 }], totalCount: 2, hasMore: true })
      .mockResolvedValueOnce({ page: 2, data: [{ id: 2 }], hasMore: false });
    await expect(readPages(client(get), path, { active: false, sort: undefined, page: 6 }, 2))
      .resolves.toEqual({ data: [{ id: 1 }, { id: 2 }], totalCount: 2 });
    expect(get.mock.calls).toEqual([1, 2].map(page => [path, { active: false, page, pageSize: 500, includeTotal: true }]));
  });

  it.each([
    { page: 1, data: [{ id: 1 }], hasMore: false },
    { page: 2, data: [{ id: 2 }], hasMore: "false" },
  ])("rejects contradictory page metadata without returning partial rows", async response => {
    const get = vi.fn()
      .mockResolvedValueOnce({ page: 1, data: [{ id: 1 }], hasMore: true })
      .mockResolvedValueOnce(response);
    await expect(readPages(client(get), path, {}, 5)).rejects.toThrow("Malformed paginated response");
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("does not start a speculative read beyond the page cap", async () => {
    const get = vi.fn().mockResolvedValue({ data: [{ id: 1 }], hasMore: true });
    await expect(readPages(client(get), path, {}, 1)).rejects.toBeInstanceOf(PaginationLimitError);
    expect(get).toHaveBeenCalledOnce();
  });

  it("discards a late final page after its caller cancels", async () => {
    const controller = new AbortController();
    const get = vi.fn(async () => {
      controller.abort();
      return { data: [{ id: 1 }], hasMore: false };
    });
    const result = withRequestContext({ signal: controller.signal }, () => readPages(client(get), path, {}, 2));
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(get).toHaveBeenCalledOnce();
  });
});
