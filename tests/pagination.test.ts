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

  it.each([
    { data: [{ id: 1 }], hasMore: false, totalCount: 2 },
    { data: [{ id: 1 }], hasMore: false, totalCount: 0 },
    { data: [{ id: 1 }], hasMore: true, totalCount: 1 },
    { data: [], hasMore: false, totalCount: -1 },
    { data: [], hasMore: false, totalCount: 1.5 },
    { data: [], hasMore: false, totalCount: "0" },
    { data: [], hasMore: false, totalCount: Number.MAX_SAFE_INTEGER + 1 },
    { data: [{ id: 1 }] },
    { data: [{ id: 1 }, { id: 2 }], hasMore: false, pageSize: 1 },
    { data: [null], hasMore: false },
    { data: [], hasMore: false, pageSize: null },
  ])("refuses impossible or incomplete envelopes without another request: %j", async response => {
    const get = vi.fn().mockResolvedValue(response);
    await expect(readPages(client(get), path, {}, 3)).rejects.toThrow(/Malformed paginated response/);
    expect(get).toHaveBeenCalledOnce();
  });

  it.each([
    { data: [{ id: 2 }], totalCount: 3 },
    { data: [{ id: 2 }, { id: 3 }] },
    { data: [] },
    { data: [{ id: "1" }] },
  ])("rejects a contradictory final page: %j", async last => {
    const get = vi.fn()
      .mockResolvedValueOnce({ data: [{ id: 1 }], totalCount: 2, hasMore: true })
      .mockResolvedValueOnce({ ...last, hasMore: false });
    await expect(readPages(client(get), path, {}, 2)).rejects.toThrow(/Malformed paginated response/);
  });

  it.each([[2, 1], [1, undefined], [undefined, 2]])(
    "rejects page size drift from %s to %s even without a total", async (first, last) => {
      const get = vi.fn()
        .mockResolvedValueOnce({ data: first === 2 ? [{ id: 1 }, { id: 2 }] : [{ id: 1 }], pageSize: first, hasMore: true })
        .mockResolvedValueOnce({ data: [{ id: 3 }], pageSize: last, hasMore: false });
      await expect(readPages(client(get), path, {}, 2)).rejects.toThrow(/page size/);
    },
  );

  it.each([true, false])("rejects a larger page without a declared size or total (hasMore=%s)", async hasMore => {
    const get = vi.fn()
      .mockResolvedValueOnce({ data: [{ id: 1 }], hasMore: true })
      .mockResolvedValueOnce({ data: [{ id: 3 }, { id: 4 }], hasMore })
      .mockResolvedValueOnce({ data: [{ id: 5 }], hasMore: false });
    await expect(readPages(client(get), path, {}, 3)).rejects.toThrow(/page size/);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("rejects a short nonfinal page but accepts a short last page under a consistent server cap", async () => {
    const get = vi.fn()
      .mockResolvedValueOnce({ data: [{ id: 1 }], pageSize: 2, hasMore: true })
      .mockResolvedValueOnce({ data: [{ id: 1 }, { id: 2 }], pageSize: 2, hasMore: true })
      .mockResolvedValueOnce({ data: [{ id: 3 }], pageSize: 2, hasMore: false });
    await expect(readPages(client(get), path, {}, 2)).rejects.toThrow(/page size/);
    expect(get).toHaveBeenCalledOnce();
    await expect(readPages(client(get), path, {}, 2)).resolves.toMatchObject({ data: [{ id: 1 }, { id: 2 }, { id: 3 }] });
  });

  it("does not mistake already rounded numbers from a custom adapter for repeated IDs", async () => {
    const get = vi.fn().mockResolvedValue(JSON.parse('[{"id":9007199254740992},{"id":9007199254740993}]'));
    await expect(readPages(client(get), path, {}, 1)).rejects.toThrow(/unsafe numeric ID/);
  });

  it("accepts an optional total first supplied on a later page and a verified empty feed", async () => {
    const get = vi.fn()
      .mockResolvedValueOnce({ data: [{ id: 1 }], totalCount: null, hasMore: true })
      .mockResolvedValueOnce({ data: [{ id: 2 }], totalCount: 2, hasMore: false })
      .mockResolvedValueOnce({ data: [], totalCount: 0, hasMore: false });
    await expect(readPages(client(get), path, {}, 2)).resolves.toMatchObject({ totalCount: 2 });
    await expect(readPages(client(get), path, {}, 1)).resolves.toEqual({ data: [], totalCount: 0 });
  });

  it("does not treat a missing continuation envelope as the last page", async () => {
    const get = vi.fn()
      .mockResolvedValueOnce({ data: [{ id: 1 }], hasMore: true })
      .mockResolvedValueOnce([{ id: 2 }]);
    await expect(readPages(client(get), path, {}, 2)).rejects.toThrow(/continuation/);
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
