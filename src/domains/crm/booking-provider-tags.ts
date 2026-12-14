import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { buildParams, dateFilterParams, paginationParams, sortParam } from "../../utils.js";

const bookingProviderTagGetSchema = z.object({
  id: z.number().int().describe("Booking provider tag ID"),
});

const bookingProviderTagCreateSchema = z.object({
  tagName: z.string().optional().describe("Booking provider tag name"),
  description: z.string().optional().describe("Booking provider tag description"),
});

const bookingProviderTagUpdateSchema = z.object({
  id: z.number().int().describe("Booking provider tag ID"),
  tagName: z.string().optional().describe("Booking provider tag name"),
  description: z.string().optional().describe("Booking provider tag description"),
});

const bookingProviderTagListSchema = dateFilterParams(
  paginationParams(
    z.object({
      name: z.string().optional().describe("Booking provider tag name"),
      ids: z.string().optional().describe("Comma-delimited booking provider tag IDs"),
      ...sortParam(["Id", "ModifiedOn", "CreatedOn"]),
    }),
  ),
);

export function registerBookingProviderTagTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "crm_booking_provider_tags_create",
    domain: "crm",
    operation: "write",
    description: "Create a booking provider tag",
    schema: bookingProviderTagCreateSchema.shape,
    request: (input) => client.post("/tenant/{tenant}/booking-provider-tags", input),
  });

  registerApiTool(registry, {
    name: "crm_booking_provider_tags_get",
    domain: "crm",
    operation: "read",
    description: "Retrieve one booking-provider tag record by ID, including its name and description. Use crm_booking_provider_tags_list to search by name, multiple IDs, or change dates.",
    schema: bookingProviderTagGetSchema.shape,
    request: (input) => client.get(
      `/tenant/{tenant}/booking-provider-tags/${input.id}`,
    ),
  });

  registerApiTool(registry, {
    name: "crm_booking_provider_tags_update",
    domain: "crm",
    operation: "write",
    description: "Patch a booking provider tag",
    schema: bookingProviderTagUpdateSchema.shape,
    request: (input) => client.patch(
      `/tenant/{tenant}/booking-provider-tags/${input.id}`,
      buildParams({
        tagName: input.tagName,
        description: input.description,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "crm_booking_provider_tags_list",
    domain: "crm",
    operation: "read",
    description: "Search booking-provider tag definitions by name, IDs, or created and modified ranges. Returns one page; use crm_booking_provider_tags_get when the tag ID is already known.",
    schema: bookingProviderTagListSchema.shape,
    request: (input) => client.get(
      "/tenant/{tenant}/booking-provider-tags",
      buildParams({
        name: input.name,
        ids: input.ids,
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
}
