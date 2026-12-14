import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServiceTitanClient } from "../../src/client.js";
import { ReferenceDataCache, referenceCache } from "../../src/cache.js";
import {
  businessUnitFilter, resolveBusinessUnitId, resolveTechnicianId, technicianFilter,
} from "../../src/domains/intelligence/resolvers.js";

function fixture(data: unknown[]) {
  return { get: vi.fn(async () => ({ data, hasMore: false })) } as unknown as ServiceTitanClient;
}

afterEach(() => {
  vi.useRealTimers();
  referenceCache.clear();
});

describe("reference lookups", () => {
  it("keeps explicit zero IDs distinct from an omitted filter", async () => {
    const client = fixture([]);
    const warnings: string[] = [];
    expect(await businessUnitFilter(client, { businessUnitId: 0, businessUnitName: "North" }, warnings)).toBe(0);
    expect(await technicianFilter(client, { technicianId: 0, technicianName: "Lee" }, warnings)).toBe(0);
    expect(client.get).not.toHaveBeenCalled();
    expect(warnings).toEqual([]);
  });

  it("prefers an exact business unit and rejects ambiguous partial names", async () => {
    const client = fixture([
      { id: 3, name: "Northwest" }, { id: "2", displayName: " North " }, { id: 1, name: "South North" },
    ]);
    expect(await resolveBusinessUnitId(client, undefined, "north")).toEqual({ id: 2, resolvedName: "North" });
    await expect(resolveBusinessUnitId(client, undefined, "nor")).rejects.toThrow(/ambiguous/);
    await expect(resolveBusinessUnitId(client, undefined, "east")).rejects.toThrow(/not found/);
    expect(client.get).toHaveBeenCalledTimes(1);
  });

  it("resolves technician nicknames and normalized names without picking the first partial match", async () => {
    const client = fixture([
      { technicianId: "1", firstName: "Sam", lastName: "Lee", nickname: "Sunny" },
      { id: 2, name: "Sam Lee Jr" },
    ]);
    expect(await resolveTechnicianId(client, undefined, "sunny")).toEqual({ id: 1, resolvedName: "Sam Lee" });
    expect(await resolveTechnicianId(client, undefined, "SAM  Lee")).toEqual({ id: 1, resolvedName: "Sam Lee" });
    await expect(resolveTechnicianId(client, undefined, "Sam")).rejects.toThrow(/ambiguous/);
    expect(client.get).toHaveBeenCalledTimes(1);
  });

  it("rebuilds indexes and sorted summaries on expiry and on clear", async () => {
    vi.useFakeTimers();
    const cache = new ReferenceDataCache(100);
    const client = fixture([{ id: 1, name: "First" }, { id: 2, name: "Alpha" }]);
    expect((await cache.lookup(client, "technicians")).map(item => item.name)).toEqual(["Alpha", "First"]);
    expect(await cache.getTechnicianName(client, 1)).toBe("First");
    expect(await cache.findTechniciansByName(client, "first")).toHaveLength(1);
    vi.advanceTimersByTime(101);
    vi.mocked(client.get).mockResolvedValue({ data: [{ id: 1, name: "Second", active: false }], hasMore: false });
    expect(await cache.findTechniciansByName(client, "first")).toEqual([]);
    expect(await cache.getTechnicianName(client, 1)).toBe("Second");
    expect(await cache.lookup(client, "technicians", "eco")).toEqual([{ id: 1, name: "Second", active: false }]);
    cache.clear();
    expect(await cache.getTechnicianName(client, 1)).toBe("Second");
    expect(client.get).toHaveBeenCalledTimes(3);
  });

  it("never truncates an invalid ID into a different record's ID", async () => {
    const client = fixture([{ id: "2oops", name: "Bad" }, { id: 2.5, name: "Fractional" }, { id: 2, name: "Good" }]);
    await expect(resolveTechnicianId(client, undefined, "fractional")).rejects.toThrow(/valid numeric ID/);
    expect(await referenceCache.lookup(client, "technicians")).toEqual([{ id: 2, name: "Good", active: true }]);
  });

  it.each([{}, { data: "invalid" }, { data: [null] }, { data: [], hasMore: "true" }])(
    "does not turn a malformed page into a cached empty data set", async page => {
      const client = fixture([{ id: 1, name: "Valid" }]);
      vi.mocked(client.get).mockResolvedValueOnce(page);
      await expect(referenceCache.getTechnicians(client)).rejects.toThrow(/invalid/i);
      expect(await referenceCache.getTechnicians(client)).toEqual([{ id: 1, name: "Valid" }]);
      expect(client.get).toHaveBeenCalledTimes(2);
    },
  );
});
