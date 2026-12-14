import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { officialRequestSchema } from "../../contracts/index.js";
import {
  activeFilterParam,
  buildParams,
  dateFilterParams,
  paginationParams,
  sortParam,
} from "../../utils.js";
const membershipStatusEnum = z.enum([
  "Active",
  "Suspended",
  "Expired",
  "Canceled",
  "Deleted",
]);

const billingFrequencyEnum = z.enum([
  "OneTime",
  "Monthly",
  "EveryOtherMonth",
  "Quarterly",
  "BiAnnual",
  "Annual",
]);

const membershipPayloadSchema = officialRequestSchema("CustomerMemberships_Create") as z.ZodObject<z.ZodRawShape>;

const membershipsListSchema = dateFilterParams(
  paginationParams(
    z.object({
      ids: z.string().optional().describe("Comma-separated membership IDs (maximum 50)"),
      customerIds: z.string().optional().describe("Comma-separated customer IDs"),
      status: membershipStatusEnum
        .optional()
        .describe("Filter by membership status"),
      duration: z
        .number()
        .int()
        .optional()
        .describe("Filter by membership duration in months"),
      billingFrequency: billingFrequencyEnum
        .optional()
        .describe("Filter by membership billing frequency"),
    }).extend(activeFilterParam()),
  ),
);

const membershipIdSchema = z.object({
  id: z.number().int().describe("Customer membership ID"),
});

const membershipUpdateSchema = (officialRequestSchema("CustomerMemberships_Update") as z.ZodObject<z.ZodRawShape>).extend({ id: z.number().int() });

const membershipCustomFieldsListSchema = dateFilterParams(
  paginationParams(
    z.object({}).extend(sortParam(["Id", "Name", "CreatedOn", "ModifiedOn"])),
  ),
);

export function registerMembershipTools(client: ServiceTitanClient, registry: ToolRegistrar) {
  registerApiTool(registry, {
    name: "memberships_list",
    domain: "memberships",
    operation: "read",
    description: "List one requested page of customer membership records using membership and customer IDs, status, active state, billing frequency, duration, and created or modified timestamps. Use memberships_get for one known sold membership and memberships_types_list for reusable membership-plan definitions.",
    schema: membershipsListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/memberships",
      buildParams({
        ids: input.ids,
        customerIds: input.customerIds,
        status: input.status,
        duration: input.duration,
        billingFrequency: input.billingFrequency,
        active: input.active,
        createdBefore: input.createdBefore,
        createdOnOrAfter: input.createdOnOrAfter,
        modifiedBefore: input.modifiedBefore,
        modifiedOnOrAfter: input.modifiedOnOrAfter,
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "memberships_custom_fields_list",
    domain: "memberships",
    operation: "read",
    description: "List one requested page of membership custom-field definitions using created and modified timestamp filters. Use this for field metadata; use memberships_list for customer membership records and their field values.",
    schema: membershipCustomFieldsListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/memberships/custom-fields",
      buildParams({
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        createdBefore: input.createdBefore,
        createdOnOrAfter: input.createdOnOrAfter,
        modifiedBefore: input.modifiedBefore,
        modifiedOnOrAfter: input.modifiedOnOrAfter,
        sort: input.sort,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "memberships_get",
    domain: "memberships",
    operation: "read",
    description: "Retrieve a single customer membership by its ServiceTitan ID. Returns the single upstream record without pagination; use memberships_list to search when the ID is unknown.",
    schema: membershipIdSchema,
    request: ({ id }) => client.get(`/tenant/{tenant}/memberships/${id}`),
  });

  registerApiTool(registry, {
    name: "memberships_create",
    domain: "memberships",
    operation: "write",
    description: "Create a customer membership sale",
    schema: membershipPayloadSchema,
    request: (input) => client.post(
      "/tenant/{tenant}/memberships/sale",
      buildParams(input),
    ),
  });

  registerApiTool(registry, {
    name: "memberships_update",
    domain: "memberships",
    operation: "write",
    description: "Update a customer membership",
    schema: membershipUpdateSchema,
    request: ({ id, ...payload }) => client.patch(
      `/tenant/{tenant}/memberships/${id}`,
      buildParams(payload),
    ),
  });

  registerApiTool(registry, {
    name: "memberships_status_changes_list",
    domain: "memberships",
    operation: "read",
    description: "Retrieve the status-change history attached to one required customer membership ID. Use memberships_get for the current membership record or memberships_list when the membership ID must be discovered first.",
    schema: membershipIdSchema,
    request: ({ id }) => client.get(`/tenant/{tenant}/memberships/${id}/status-changes`),
  });
}
