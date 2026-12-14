import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { buildParams, dateFilterParams, paginationParams, sortParam } from "../../utils.js";
const serviceAgreementStatusEnum = z.enum([
  "Draft",
  "Sent",
  "Rejected",
  "Accepted",
  "Activated",
  "Canceled",
  "Expired",
  "AutoRenew",
]);

const serviceAgreementIdSchema = z.object({
  id: z.number().int().describe("Service agreement ID"),
});

const serviceAgreementListSchema = dateFilterParams(
  paginationParams(
    z
      .object({
        ids: z
          .string()
          .optional()
          .describe("Comma-separated service agreement IDs (maximum 50)"),
        customerIds: z.string().optional().describe("Comma-separated customer IDs"),
        businessUnitIds: z
          .string()
          .optional()
          .describe("Comma-separated business unit IDs"),
        status: serviceAgreementStatusEnum
          .optional()
          .describe("Filter by service agreement status"),
      })
      .extend(sortParam(["Id", "Name", "CreatedOn", "ModifiedOn", "StartDate", "EndDate"])),
  ),
);

export function registerServiceAgreementTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
) {
  registerApiTool(registry, {
    name: "memberships_service_agreements_list",
    domain: "memberships",
    operation: "read",
    description: "List one requested page of customer service agreements using agreement, customer, business-unit, status, and created or modified timestamp filters. Use memberships_service_agreements_get for a known agreement; use memberships_list for customer membership sales rather than agreement records.",
    schema: serviceAgreementListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/service-agreements",
      buildParams({
        ids: input.ids,
        customerIds: input.customerIds,
        businessUnitIds: input.businessUnitIds,
        status: input.status,
        createdBefore: input.createdBefore,
        createdOnOrAfter: input.createdOnOrAfter,
        modifiedBefore: input.modifiedBefore,
        modifiedOnOrAfter: input.modifiedOnOrAfter,
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        sort: input.sort,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "memberships_service_agreements_get",
    domain: "memberships",
    operation: "read",
    description: "Retrieve a service agreement by its ServiceTitan ID. Returns the single upstream record without pagination; use memberships_service_agreements_list to search when the ID is unknown.",
    schema: serviceAgreementIdSchema,
    request: ({ id }) => client.get(`/tenant/{tenant}/service-agreements/${id}`),
  });
}
