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
const recurringServiceEventStatusEnum = z.enum([
  "NotAttempted",
  "Unreachable",
  "Contacted",
  "Won",
  "Dismissed",
]);

const recurrenceTypeEnum = z.enum([
  "Weekly",
  "Monthly",
  "Seasonal",
  "Daily",
  "NthWeekdayOfMonth",
]);

const durationTypeEnum = z.enum(["Continuous", "NumberOfVisits"]);

const recurringServicePayloadSchema = z.object({
  membershipId: z
    .number()
    .int()
    .optional()
    .describe("Customer membership ID associated with this recurring service"),
  locationId: z.number().int().optional().describe("Location ID for this recurring service"),
  recurringServiceTypeId: z
    .number()
    .int()
    .optional()
    .describe("Recurring service type ID"),
  summary: z.string().optional().describe("Short summary for the recurring service"),
  startDate: z.string().optional().describe("Recurring service start date"),
  endDate: z.string().optional().describe("Recurring service end date"),
  nextServiceDate: z
    .string()
    .optional()
    .describe("Next scheduled service date for this recurring service"),
  active: z.boolean().optional().describe("Whether the recurring service is active"),
  autoRenew: z.boolean().optional().describe("Whether the recurring service auto-renews"),
});

const recurringServiceIdSchema = z.object({
  id: z.number().int().describe("Recurring service ID"),
});

const recurringServiceUpdateSchema = recurringServicePayloadSchema.extend({
  id: z.number().int().describe("Recurring service ID"),
});

const recurringServicesListSchema = dateFilterParams(
  paginationParams(
    z.object({
      ids: z
        .string()
        .optional()
        .describe("Comma-separated recurring service IDs (maximum 50)"),
      membershipIds: z
        .string()
        .optional()
        .describe("Comma-separated customer membership IDs"),
      locationIds: z.string().optional().describe("Comma-separated location IDs"),
    }).extend(activeFilterParam()),
  ),
);

const recurringServiceEventIdSchema = z.object({
  id: z.number().int().describe("Recurring service event ID"),
});

const recurringServiceEventsListSchema = dateFilterParams(
  paginationParams(
    z.object({
      ids: z
        .string()
        .optional()
        .describe("Comma-separated recurring service event IDs (maximum 50)"),
      locationId: z.number().int().optional().describe("Filter by location ID"),
      jobId: z.number().int().optional().describe("Filter by job ID"),
      status: recurringServiceEventStatusEnum
        .optional()
        .describe("Filter by recurring service event follow-up status"),
    }),
  ),
);

const recurringServiceTypeIdSchema = z.object({
  id: z.number().int().describe("Recurring service type ID"),
});

const recurringServiceTypesListSchema = dateFilterParams(
  paginationParams(
    z
      .object({
        ids: z
          .string()
          .optional()
          .describe("Comma-separated recurring service type IDs (maximum 50)"),
        membershipTypeId: z
          .number()
          .int()
          .optional()
          .describe("Filter by membership type ID"),
        recurrenceType: recurrenceTypeEnum
          .optional()
          .describe("Filter by recurrence type"),
        durationType: durationTypeEnum
          .optional()
          .describe("Filter by duration type"),
      })
      .extend(activeFilterParam())
      .extend(sortParam(["Id", "Name", "CreatedOn", "ModifiedOn"])),
  ),
);

export function registerRecurringServiceTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
) {
  registerApiTool(registry, {
    name: "memberships_recurring_services_get",
    domain: "memberships",
    operation: "read",
    description: "Retrieve a recurring service by its ServiceTitan ID. Returns the single upstream record without pagination; use memberships_recurring_services_list to search when the ID is unknown.",
    schema: recurringServiceIdSchema,
    request: ({ id }) => client.get(`/tenant/{tenant}/recurring-services/${id}`),
  });

  registerApiTool(registry, {
    name: "memberships_recurring_services_list",
    domain: "memberships",
    operation: "read",
    description: "List one requested page of customer-location recurring services using service, membership, and location IDs, active state, and created or modified timestamps. Use memberships_recurring_services_get for one known service and memberships_types_recurring_service_items_list for plan-level service configuration.",
    schema: recurringServicesListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/recurring-services",
      buildParams({
        ids: input.ids,
        membershipIds: input.membershipIds,
        locationIds: input.locationIds,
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
    name: "memberships_recurring_services_update",
    domain: "memberships",
    operation: "write",
    description: "Update a recurring service",
    schema: recurringServiceUpdateSchema,
    request: ({ id, ...payload }) => client.patch(
      `/tenant/{tenant}/recurring-services/${id}`,
      buildParams(payload),
    ),
  });

  registerApiTool(registry, {
    name: "memberships_recurring_service_events_list",
    domain: "memberships",
    operation: "read",
    description: "List one requested page of recurring-service events using event IDs, status, job, location, and created or modified timestamp filters. Use memberships_recurring_services_get for the parent service record; use job tools for a job referenced by an event.",
    schema: recurringServiceEventsListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/recurring-service-events",
      buildParams({
        ids: input.ids,
        locationId: input.locationId,
        jobId: input.jobId,
        status: input.status,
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
    name: "memberships_recurring_service_events_mark_complete",
    domain: "memberships",
    operation: "write",
    description: "Mark a recurring service event as complete",
    schema: recurringServiceEventIdSchema,
    request: ({ id }) => client.post(
      `/tenant/{tenant}/recurring-service-events/${id}/mark-complete`,
    ),
  });

  registerApiTool(registry, {
    name: "memberships_recurring_service_events_mark_incomplete",
    domain: "memberships",
    operation: "write",
    description: "Mark a recurring service event as incomplete",
    schema: recurringServiceEventIdSchema,
    request: ({ id }) => client.post(
      `/tenant/{tenant}/recurring-service-events/${id}/mark-incomplete`,
    ),
  });

  registerApiTool(registry, {
    name: "memberships_recurring_service_types_get",
    domain: "memberships",
    operation: "read",
    description: "Retrieve a recurring service type by its ServiceTitan ID. Returns the single upstream record without pagination; use memberships_recurring_service_types_list to search when the ID is unknown.",
    schema: recurringServiceTypeIdSchema,
    request: ({ id }) => client.get(`/tenant/{tenant}/recurring-service-types/${id}`),
  });

  registerApiTool(registry, {
    name: "memberships_recurring_service_types_list",
    domain: "memberships",
    operation: "read",
    description: "List one requested page of recurring-service type definitions using IDs, membership type, recurrence type, duration type, active state, and created or modified timestamps. Use memberships_recurring_service_types_get for one known type and memberships_recurring_services_list for customer-location service instances.",
    schema: recurringServiceTypesListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/recurring-service-types",
      buildParams({
        ids: input.ids,
        membershipTypeId: input.membershipTypeId,
        recurrenceType: input.recurrenceType,
        durationType: input.durationType,
        active: input.active,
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
}
