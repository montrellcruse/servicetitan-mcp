import { describe, expect, it } from "vitest";
import { findOfficialOperation, getOfficialOperation, OFFICIAL_OPERATIONS } from "../../src/contracts/index.js";
import { resolveServiceTitanRequest } from "../../src/contracts/resolve-route.js";

describe("indexed ServiceTitan operations", () => {
  it("returns the original contract for every pinned method and concrete full path", () => {
    for (const contract of OFFICIAL_OPERATIONS) {
      const path = contract.fullPath.replace("{tenant}", "42").replace(/\{[^}]+\}/g, "17");
      const resolved = resolveServiceTitanRequest(path, "42", contract.method.toLowerCase());
      expect(resolved.path).toBe(path);
      expect(OFFICIAL_OPERATIONS[resolved.operation.sourceIndex]).toBe(contract);
      expect(findOfficialOperation(contract.method, path)).toBe(contract);
    }
  });

  it("requires the literal route's method even when another module has a wildcard", () => {
    const path = "tenant/{tenant}/locations/rates";
    expect(resolveServiceTitanRequest(path, "42", "get").operation.id).toBe("LocationLaborType_GetListByLocations");
    expect(() => resolveServiceTitanRequest(path, "42", "patch")).toThrow(/No pinned ServiceTitan PATCH/);
    expect(resolveServiceTitanRequest("/tenant/42/locations/17", "42", "patch").operation.id).toBe("Locations_Update");
  });

  it("retains the unqualified category owner without overriding explicit modules", () => {
    expect(resolveServiceTitanRequest("/tenant/42/categories/17", "42", "get").operation.id).toBe("Categories_Get");
    expect(resolveServiceTitanRequest("/marketing/v2/tenant/42/categories/17", "42", "get").operation.id)
      .toBe("CampaignCategories_Get");
    expect(() => resolveServiceTitanRequest("/marketing/v2/tenant/42/categories/17", "42", "delete"))
      .toThrow(/No pinned ServiceTitan DELETE/);
  });

  it("keeps duplicate operation IDs ambiguous and unknown IDs absent", () => {
    expect(() => getOfficialOperation("Jobs_Get")).toThrow(/found 2/);
    expect(() => getOfficialOperation("Unknown_Get")).toThrow(/found 0/);
    expect(findOfficialOperation("GET", "/unknown/v2/tenant/42/customers")).toBeUndefined();
    expect(findOfficialOperation("GET", "/crm/v2/tenant/42/customers/")).toBeUndefined();
    expect(findOfficialOperation("", "/crm/v2/tenant/42/customers")).toBeUndefined();
  });
});
