import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { buildParams, paginationParams } from "../../utils.js";

const dynamicValueSetSchema = paginationParams(
  z.object({
    dynamicSetId: z
      .string()
      .describe("Dynamic set ID from report metadata"),
  }),
);

export function registerDynamicValueSetTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "reporting_dynamic_value_sets_get",
    domain: "reporting",
    operation: "read",
    description: "Resolve selectable values for a report dynamic-value-set identifier. Use values from the report definition to supply the required identifier and paging inputs when that report parameter offers dynamic choices.",
    schema: dynamicValueSetSchema.shape,
    request: ({ dynamicSetId, ...query }) => client.get(
      `/tenant/{tenant}/dynamic-value-sets/${dynamicSetId}`,
      buildParams(query),
    ),
  });
}
