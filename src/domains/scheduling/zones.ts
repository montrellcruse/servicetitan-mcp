import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import {
  activeFilterParam,
  buildParams,
  dateFilterParams,
  paginationParams,
  sortParam,
} from "../../utils.js";

function withDescribedDateFilters<T extends z.ZodRawShape>(schema: z.ZodObject<T>) {
  return dateFilterParams(schema).extend({
    createdBefore: z
      .string()
      .datetime()
      .optional()
      .describe("Return zones created before this UTC timestamp"),
    createdOnOrAfter: z
      .string()
      .datetime()
      .optional()
      .describe("Return zones created on or after this UTC timestamp"),
    modifiedBefore: z
      .string()
      .datetime()
      .optional()
      .describe("Return zones modified before this UTC timestamp"),
    modifiedOnOrAfter: z
      .string()
      .datetime()
      .optional()
      .describe("Return zones modified on or after this UTC timestamp"),
  });
}
const zoneListSchema = paginationParams(
  withDescribedDateFilters(
    z.object({
      ...activeFilterParam(),
      ...sortParam(["Id", "CreatedOn", "ModifiedOn"]),
    }),
  ),
);

export function registerSchedulingZoneTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "scheduling_zones_get",
    domain: "scheduling",
    operation: "read",
    description: "Retrieve a zone by its ServiceTitan ID. Returns the single upstream record without pagination; use scheduling_zones_list to search when the ID is unknown.",
    schema: {
      id: z.number().int().describe("Zone ID"),
    },
    request: ({ id }) => client.get(`/tenant/{tenant}/zones/${id}`),
  });

  registerApiTool(registry, {
    name: "scheduling_zones_list",
    domain: "scheduling",
    operation: "read",
    description: "List one requested page of scheduling zones using active state and created or modified timestamp filters. Use scheduling_zones_get for one known zone ID; use scheduling_business_hours_list for configured operating hours rather than geographic zone definitions.",
    schema: zoneListSchema.shape,
    request: (input) => client.get("/tenant/{tenant}/zones", buildParams(input)),
  });
}
