import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { buildParams, paginationParams, sortParam } from "../../utils.js";

const campaignCostPayloadSchema = z.object({
  year: z.number().int().optional().describe("Cost year"),
  month: z.number().int().optional().describe("Cost month"),
  dailyCost: z.number().optional().describe("Daily cost"),
  campaignId: z.number().int().optional().describe("Campaign ID"),
});

const campaignCostCreateSchema = campaignCostPayloadSchema.extend({
  year: z.number().int().describe("Cost year"),
  month: z.number().int().describe("Cost month"),
  dailyCost: z.number().describe("Daily cost"),
  campaignId: z.number().int().describe("Campaign ID"),
});

const campaignCostIdSchema = z.object({
  id: z.number().int().describe("Campaign cost ID"),
});

const campaignCostUpdateSchema = z.object({
  id: z.number().int().describe("Campaign cost ID"),
  payload: campaignCostPayloadSchema.optional().describe("Campaign cost update payload"),
});

const campaignCostsListSchema = paginationParams(
  z.object({
    year: z.number().int().optional().describe("Cost year"),
    month: z.number().int().optional().describe("Cost month"),
    campaignId: z.number().int().optional().describe("Campaign ID"),
    ...sortParam(["Id", "Date"]),
  }),
);

export function registerMarketingCampaignCostTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "marketing_campaign_costs_list",
    domain: "marketing",
    operation: "read",
    description: "Search campaign costs across campaigns by campaign ID, year, or month. Returns one page; use marketing_campaigns_costs_list when a specific campaign ID is the required path scope.",
    schema: campaignCostsListSchema.shape,
    request: (input) => client.get(
      "/tenant/{tenant}/costs",
      buildParams({
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        year: input.year,
        month: input.month,
        campaignId: input.campaignId,
        sort: input.sort,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "marketing_campaign_costs_create",
    domain: "marketing",
    operation: "write",
    description: "Create a campaign cost",
    schema: campaignCostCreateSchema.shape,
    request: (input) => client.post("/tenant/{tenant}/costs", input),
  });

  registerApiTool(registry, {
    name: "marketing_campaign_costs_get",
    domain: "marketing",
    operation: "read",
    description: "Retrieve one campaign-cost record by cost ID. Use marketing_campaign_costs_list to search when the cost ID is unknown.",
    schema: campaignCostIdSchema.shape,
    request: (input) => client.get(`/tenant/{tenant}/costs/${input.id}`),
  });

  registerApiTool(registry, {
    name: "marketing_campaign_costs_update",
    domain: "marketing",
    operation: "write",
    description: "Update a campaign cost",
    schema: campaignCostUpdateSchema.shape,
    request: (input) => client.patch(`/tenant/{tenant}/costs/${input.id}`, input.payload),
  });

  registerApiTool(registry, {
    name: "marketing_campaign_costs_delete",
    domain: "marketing",
    operation: "delete",
    description: "Delete a campaign cost",
    schema: campaignCostIdSchema.shape,
    request: (input) => client.delete(`/tenant/{tenant}/costs/${input.id}`),
  });
}
