import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";

const hourRangeSchema = z.object({
  fromHour: z.number().int().describe("Starting hour (0-23)"),
  toHour: z.number().int().describe("Ending hour (0-23)"),
});

export function registerSchedulingBusinessHourTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "scheduling_business_hours_list",
    domain: "scheduling",
    operation: "read",
    description: "Retrieve the tenant business-hours configuration used for scheduling availability. This returns configured hours rather than appointment records or calculated open capacity.",
    schema: {},
    request: () => client.get("/tenant/{tenant}/business-hours"),
  });

  registerApiTool(registry, {
    name: "scheduling_business_hours_create",
    domain: "scheduling",
    operation: "write",
    description: "Create business hour configuration",
    schema: {
      weekdays: z
        .array(hourRangeSchema)
        .optional()
        .describe("Weekday hour ranges to configure"),
      saturday: z
        .array(hourRangeSchema)
        .optional()
        .describe("Saturday hour ranges to configure"),
      sunday: z.array(hourRangeSchema).optional().describe("Sunday hour ranges to configure"),
    },
    request: (input) => client.post("/tenant/{tenant}/business-hours", {
      weekdays: input.weekdays ?? [],
      saturday: input.saturday ?? [],
      sunday: input.sunday ?? [],
    }),
  });
}
