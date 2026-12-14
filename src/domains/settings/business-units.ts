import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { activeFilterParam, buildParams, dateFilterParams, paginationParams } from "../../utils.js";

const businessUnitUpdateSchema = z.object({
  name: z.string().optional().describe("Business unit name"),
  description: z.string().optional().describe("Business unit description"),
  active: z.boolean().optional().describe("Whether the business unit is active"),
  externalData: z
    .array(
      z
        .object({
          key: z.string().describe("External data key"),
          value: z.string().describe("External data value"),
        })
        .describe("External data entry"),
    )
    .optional()
    .describe("External data entries"),
});

const businessUnitListSchema = dateFilterParams(
  paginationParams(
    z.object({
      ...activeFilterParam(),
      ids: z.string().optional().describe("Comma-separated IDs (max 50)"),
      name: z.string().optional().describe("Business unit name filter"),
      externalDataApplicationGuid: z
        .string()
        .uuid()
        .optional()
        .describe("External data application GUID"),
    }),
  ),
);

export function registerBusinessUnitTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "settings_business_units_get",
    domain: "settings",
    operation: "read",
    description: "Retrieve one business unit by its required ID. Use settings_business_units_list to search when the ID is unknown.",
    schema: {
      id: z.number().int().describe("Business unit ID"),
      externalDataApplicationGuid: z
        .string()
        .uuid()
        .optional()
        .describe("External data application GUID"),
    },
    request: ({ id, externalDataApplicationGuid }) => client.get(
      `/tenant/{tenant}/business-units/${id}`,
      buildParams({ externalDataApplicationGuid }),
    ),
  });

  registerApiTool(registry, {
    name: "settings_business_units_list",
    domain: "settings",
    operation: "read",
    description: "List one requested page of business units, optionally filtered by IDs, name, active state, dates, or external-data application. Use the get tool for one known ID or the export feed for synchronization.",
    schema: businessUnitListSchema.shape,
    request: (input) => client.get(`/tenant/{tenant}/business-units`, buildParams(input)),
  });

  registerApiTool(registry, {
    name: "settings_business_units_update",
    domain: "settings",
    operation: "write",
    description: "Update a business unit",
    schema: {
      id: z.number().int().describe("Business unit ID"),
      body: businessUnitUpdateSchema.describe("Business unit update payload"),
    },
    request: ({ id, body }) => client.patch(`/tenant/{tenant}/business-units/${id}`, buildParams(body)),
  });
}
