/**
 * Reference data lookup tool — cached technicians, business units, payment types,
 * and membership types. Use this to discover IDs before calling other intel tools,
 * or to search by name.
 */
import { z } from "../../schema.js";

import type { ServiceTitanClient } from "../../client.js";
import { REFERENCE_TYPES } from "../../reference-data.js";
import { referenceCache } from "../../cache.js";
import type { ToolRegistrar } from "../../registry.js";
import { toolError, toolResult } from "../../utils.js";

const lookupSchema = z.object({
  type: z
    .enum(REFERENCE_TYPES)
    .describe("Type of reference data to look up"),
  search: z
    .string()
    .optional()
    .describe("Search by name (partial match). Omit to list all."),
});

export function registerIntelligenceLookupTool(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registry.register({
    name: "intel_lookup",
    domain: "intelligence",
    operation: "read",
    readinessDomains: ["people", "settings", "payment-types", "memberships"],
    description:
      "Look up technicians, business units, payment types, or membership types for use in intelligence-tool filters. Returns matching IDs and names from a 30-minute in-process cache; search performs a case-insensitive name match, while omission returns the available cached set." +
      '\n\nExamples:\n- "What are our business units?" -> type="business-units"' +
      '\n- "Find technician named John" -> type="technicians", search="John"' +
      '\n- "List all payment types" -> type="payment-types"' +
      '\n- "What membership types do we have?" -> type="membership-types"',
    schema: lookupSchema.shape,
    handler: async (params) => {
      try {
        const input = lookupSchema.parse(params);
        const items = await referenceCache.lookup(client, input.type, input.search);
        return toolResult({
          type: input.type,
          search: input.search ?? null,
          count: items.length,
          items,
          _cache: "Results cached for 30 minutes. Subsequent lookups are instant.",
        });
      } catch (error: unknown) {
        return toolError(error);
      }
    },
  });
}
