import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { officialRequestSchema } from "../../contracts/index.js";
import { activeFilterParam, buildParams, paginationParams } from "../../utils.js";

const arrivalWindowConfigurationSchema = officialRequestSchema("ArrivalWindows_UpdatedConfiguration") as z.ZodObject<z.ZodRawShape>;

function withDescribedDateFilters<T extends z.ZodRawShape>(schema: z.ZodObject<T>) {
  return schema.extend({
    createdBefore: z
      .string()
      .datetime({ offset: true })
      .optional()
      .describe("Return items created before this UTC timestamp"),
    createdOnOrAfter: z
      .string()
      .datetime({ offset: true })
      .optional()
      .describe("Return items created on or after this UTC timestamp"),
  });
}
const arrivalWindowListSchema = paginationParams(
  withDescribedDateFilters(
    z.object({
      ...activeFilterParam(),
    }),
  ),
);

export function registerDispatchArrivalWindowTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "dispatch_arrival_windows_create",
    domain: "dispatch",
    operation: "write",
    description: "Create a new arrival window",
    schema: {
      start: z.string().describe("Arrival window start time"),
      duration: z.string().describe("Arrival window duration"),
      businessUnitIds: z
        .array(z.number().int().describe("Business unit ID"))
        .min(1)
        .describe("Business units that can use this arrival window"),
      active: z.boolean().describe("Whether the arrival window is active"),
    },
    request: ({ start, duration, businessUnitIds, active }) => client.post("/tenant/{tenant}/arrival-windows", {
      start,
      duration,
      businessUnitIds,
      active,
    }),
  });

  registerApiTool(registry, {
    name: "dispatch_arrival_windows_get",
    domain: "dispatch",
    operation: "read",
    description: "Retrieve one arrival-window definition by ID, including its time span and applicable business units. Use dispatch_arrival_windows_list to browse by active state or creation time.",
    schema: {
      id: z.number().int().describe("Arrival window ID"),
    },
    request: ({ id }) => client.get(`/tenant/{tenant}/arrival-windows/${id}`),
  });

  registerApiTool(registry, {
    name: "dispatch_arrival_windows_list",
    domain: "dispatch",
    operation: "read",
    description: "List one page of arrival-window definitions, optionally filtered by active state or creation time. Each record supplies a configured window and applicable business units; use dispatch_arrival_windows_get for a known ID.",
    schema: arrivalWindowListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/arrival-windows",
      buildParams(input),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_arrival_windows_activate",
    domain: "dispatch",
    operation: "write",
    description: "Activate an arrival window",
    schema: {
      id: z.number().int().describe("Arrival window ID"),
      isActive: z.boolean().describe("Whether the arrival window is active"),
    },
    request: ({ id, isActive }) => client.put(`/tenant/{tenant}/arrival-windows/${id}/activated`, { isActive }),
  });

  registerApiTool(registry, {
    name: "dispatch_arrival_window_configuration_get",
    domain: "dispatch",
    operation: "read",
    description: "Retrieve the tenant-wide arrival-window configuration as one unpaged response. It returns scheduling configuration rather than an individual window; use dispatch_arrival_windows_get or list for window definitions.",
    schema: {},
    request: () => client.get("/tenant/{tenant}/arrival-windows/configuration"),
  });

  registerApiTool(registry, {
    name: "dispatch_arrival_window_configuration_update",
    domain: "dispatch",
    operation: "write",
    description: "Update arrival window configuration",
    schema: arrivalWindowConfigurationSchema,
    request: (input) => client.post(
      "/tenant/{tenant}/arrival-windows/configuration",
      buildParams(input),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_arrival_windows_update",
    domain: "dispatch",
    operation: "write",
    description: "Update an arrival window",
    schema: {
      id: z.number().int().describe("Arrival window ID"),
      start: z.string().optional().describe("Arrival window start time"),
      duration: z.string().optional().describe("Arrival window duration"),
      businessUnitIds: z
        .array(z.number().int().describe("Business unit ID"))
        .optional()
        .describe("Business units that can use this arrival window"),
      active: z.boolean().optional().describe("Whether the arrival window is active"),
    },
    request: ({ id, ...rest }) => client.put(
      `/tenant/{tenant}/arrival-windows/${id}`,
      buildParams(rest),
    ),
  });
}
