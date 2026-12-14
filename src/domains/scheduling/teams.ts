import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { buildParams, dateFilterParams, paginationParams, sortParam } from "../../utils.js";

function withDescribedDateFilters<T extends z.ZodRawShape>(schema: z.ZodObject<T>) {
  return dateFilterParams(schema).extend({
    createdBefore: z
      .string()
      .datetime()
      .optional()
      .describe("Return teams created before this UTC timestamp"),
    createdOnOrAfter: z
      .string()
      .datetime()
      .optional()
      .describe("Return teams created on or after this UTC timestamp"),
    modifiedBefore: z
      .string()
      .datetime()
      .optional()
      .describe("Return teams modified before this UTC timestamp"),
    modifiedOnOrAfter: z
      .string()
      .datetime()
      .optional()
      .describe("Return teams modified on or after this UTC timestamp"),
  });
}
const teamListSchema = paginationParams(
  withDescribedDateFilters(
    z.object({
      ...sortParam(["Id", "CreatedOn", "ModifiedOn"]),
      includeInactive: z.boolean().optional().describe("Whether to include inactive teams"),
    }),
  ),
);

export function registerSchedulingTeamTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "scheduling_teams_list",
    domain: "scheduling",
    operation: "read",
    description: "List one requested page of scheduling teams using includeInactive and created or modified timestamp filters. Use scheduling_teams_get for one known team ID; use scheduling appointment assignments for technician-to-appointment assignments rather than team definitions.",
    schema: teamListSchema.shape,
    request: (input) => client.get("/tenant/{tenant}/teams", buildParams(input)),
  });

  registerApiTool(registry, {
    name: "scheduling_teams_create",
    domain: "scheduling",
    operation: "write",
    description: "Create a team",
    schema: {
      name: z.string().describe("Team name"),
      active: z.boolean().optional().describe("Whether the team is active"),
    },
    request: ({ name, active }) => client.post("/tenant/{tenant}/teams", buildParams({ name, active })),
  });

  registerApiTool(registry, {
    name: "scheduling_teams_get",
    domain: "scheduling",
    operation: "read",
    description: "Retrieve a team by its ServiceTitan ID. Returns the single upstream record without pagination; use scheduling_teams_list to search when the ID is unknown.",
    schema: {
      id: z.number().int().describe("Team ID"),
    },
    request: ({ id }) => client.get(`/tenant/{tenant}/teams/${id}`),
  });

  registerApiTool(registry, {
    name: "scheduling_teams_delete",
    domain: "scheduling",
    operation: "delete",
    description: "Delete a team",
    schema: {
      id: z.number().int().describe("Team ID"),
    },
    request: async ({ id }) => {
      await client.delete(`/tenant/{tenant}/teams/${id}`);
      return { success: true, message: "Team deleted successfully." };
    },
  });
}
