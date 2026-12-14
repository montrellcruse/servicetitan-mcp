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
  toolError,
  toolResult,
} from "../../utils.js";

const locationAddressSchema = z.object({
  street: z.string().optional().describe("Street"),
  unit: z.string().optional().describe("Unit"),
  city: z.string().optional().describe("City"),
  state: z.string().optional().describe("State"),
  zip: z.string().optional().describe("Zip code"),
  country: z.string().optional().describe("Country"),
  latitude: z.number().optional().describe("Latitude"),
  longitude: z.number().optional().describe("Longitude"),
});

const locationCustomFieldSchema = z.object({
  typeId: z.number().int().optional().describe("Custom field type ID"),
  name: z.string().optional().describe("Custom field name"),
  value: z.string().optional().describe("Custom field value"),
});

const locationExternalDataSchema = z.object({
  key: z.string().optional().describe("External data key"),
  value: z.string().optional().describe("External data value"),
});

const locationIdSchema = z.object({
  id: z.number().int().describe("Location ID"),
});

const locationNoteSchema = z.object({
  id: z.number().int().describe("Location ID"),
  noteId: z.number().int().describe("Note ID"),
});

const locationContactIdSchema = z.object({
  id: z.number().int().describe("Location ID"),
  contactId: z.number().int().describe("Contact ID"),
});

const locationTagSchema = z.object({
  id: z.number().int().describe("Location ID"),
  tagTypeId: z.number().int().describe("Tag type ID"),
});

const locationUpdatePayloadSchema = z.object({
  customerId: z.number().int().optional().describe("Customer ID"),
  active: z.boolean().optional().describe("Active flag"),
  name: z.string().optional().describe("Location name"),
  address: locationAddressSchema.optional().describe("Address"),
  customFields: z.array(locationCustomFieldSchema).optional().describe("Custom fields"),
  zoneId: z.number().int().optional().describe("Zone ID"),
  tagTypeIds: z.array(z.number().int()).optional().describe("Tag type IDs"),
  externalData: z.array(locationExternalDataSchema).optional().describe("External data entries"),
  taxZoneId: z.number().int().optional().describe("Tax zone ID"),
});

const locationUpdateSchema = z.object({
  id: z.number().int().describe("Location ID"),
  payload: locationUpdatePayloadSchema.optional().describe("Location patch payload"),
});

const locationCreateSchema = officialRequestSchema("Locations_Create") as z.ZodObject<z.ZodRawShape>;

const locationListSchema = dateFilterParams(
  paginationParams(
    z.object({
      ids: z.string().optional().describe("Comma-delimited location IDs"),
      name: z.string().optional().describe("Filter by location name"),
      customerId: z.number().int().optional().describe("Filter by customer ID"),
      street: z.string().optional().describe("Filter by street"),
      unit: z.string().optional().describe("Filter by unit"),
      city: z.string().optional().describe("Filter by city"),
      state: z.string().optional().describe("Filter by state"),
      zip: z.string().optional().describe("Filter by zip"),
      country: z.string().optional().describe("Filter by country"),
      latitude: z.number().optional().describe("Filter by latitude"),
      longitude: z.number().optional().describe("Filter by longitude"),
      ...activeFilterParam(),
      externalDataApplicationGuid: z
        .string()
        .uuid()
        .optional()
        .describe("External data application GUID"),
      externalDataKey: z.string().optional().describe("External data key"),
      externalDataValues: z.string().optional().describe("External data values"),
      ...sortParam(["Id", "ModifiedOn", "CreatedOn"]),
    }),
  ),
);

const locationNotesListSchema = dateFilterParams(
  paginationParams(
    z.object({
      id: z.number().int().describe("Location ID"),
    }),
  ),
);

const locationCreateNoteSchema = (officialRequestSchema("Locations_CreateNote") as z.ZodObject<z.ZodRawShape>).extend({ id: z.number().int() });

const locationContactsListSchema = paginationParams(
  z.object({
    id: z.number().int().describe("Location ID"),
  }),
);

const locationCreateContactSchema = (officialRequestSchema("Locations_CreateContact") as z.ZodObject<z.ZodRawShape>).extend({ id: z.number().int() });
const locationUpdateContactSchema = (officialRequestSchema("Locations_UpdateContact") as z.ZodObject<z.ZodRawShape>).extend({ id: z.number().int(), contactId: z.number().int() });

const locationModifiedContactsListSchema = dateFilterParams(
  paginationParams(
    z.object({
      locationIds: z.string().optional().describe("Comma-delimited location IDs"),
    }),
  ),
);

const locationCustomFieldTypesSchema = dateFilterParams(
  paginationParams(
    z.object({
      ...sortParam(["Id", "ModifiedOn", "CreatedOn"]),
    }),
  ),
);

const locationLaborTypesListSchema = paginationParams(
  z
    .object({
      locationIds: z.string().optional().describe("Comma-delimited location IDs"),
      createdBefore: z.string().datetime().optional().describe("Created before timestamp"),
      createdOnOrAfter: z
        .string()
        .datetime()
        .optional()
        .describe("Created on or after timestamp"),
      sort: z
        .string()
        .optional()
        .describe("Sort: +Location/-Location or +CreatedOn/-CreatedOn"),
    })
    .extend(activeFilterParam()),
);

export function registerLocationTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "crm_locations_get",
    domain: "crm",
    operation: "read",
    description: "Retrieve one service-location record by ID, including its customer and address data. Use crm_locations_list to search by customer, address, external data, activity, or date ranges.",
    schema: locationIdSchema.shape,
    request: (input) => client.get(`/tenant/{tenant}/locations/${input.id}`),
  });

  registerApiTool(registry, {
    name: "crm_locations_update",
    domain: "crm",
    operation: "write",
    description: "Patch a location",
    schema: locationUpdateSchema.shape,
    request: (input) => client.patch(`/tenant/{tenant}/locations/${input.id}`, input.payload),
  });

  registerApiTool(registry, {
    name: "crm_locations_create",
    domain: "crm",
    operation: "write",
    description: "Create a location",
    schema: locationCreateSchema,
    request: (input) => client.post(
      "/tenant/{tenant}/locations",
      input,
    ),
  });

  registerApiTool(registry, {
    name: "crm_locations_list",
    domain: "crm",
    operation: "read",
    description: "Search service locations by IDs, customer, name, address, coordinates, external data, activity, or date ranges. Returns one page; use crm_locations_get for a known ID.",
    schema: locationListSchema.shape,
    request: (input) => client.get(
      "/tenant/{tenant}/locations",
      buildParams({
        ids: input.ids,
        name: input.name,
        customerId: input.customerId,
        street: input.street,
        unit: input.unit,
        city: input.city,
        state: input.state,
        zip: input.zip,
        country: input.country,
        latitude: input.latitude,
        longitude: input.longitude,
        active: input.active,
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        sort: input.sort,
        createdBefore: input.createdBefore,
        createdOnOrAfter: input.createdOnOrAfter,
        modifiedBefore: input.modifiedBefore,
        modifiedOnOrAfter: input.modifiedOnOrAfter,
        externalDataApplicationGuid: input.externalDataApplicationGuid,
        externalDataKey: input.externalDataKey,
        externalDataValues: input.externalDataValues,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "crm_locations_notes_list",
    domain: "crm",
    operation: "read",
    description: "List one page of notes attached to a known service location, optionally filtered by created or modified timestamps. Requires the location ID.",
    schema: locationNotesListSchema.shape,
    request: (input) => client.get(
      `/tenant/{tenant}/locations/${input.id}/notes`,
      buildParams({
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        createdBefore: input.createdBefore,
        createdOnOrAfter: input.createdOnOrAfter,
        modifiedBefore: input.modifiedBefore,
        modifiedOnOrAfter: input.modifiedOnOrAfter,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "crm_locations_notes_create",
    domain: "crm",
    operation: "write",
    description: "Create a note for a location",
    schema: locationCreateNoteSchema,
    request: ({ id, ...body }) => client.post(`/tenant/{tenant}/locations/${id}/notes`, body),
  });

  registerApiTool(registry, {
    name: "crm_locations_notes_delete",
    domain: "crm",
    operation: "delete",
    description: "Delete a location note",
    schema: locationNoteSchema.shape,
    request: async (input) => {
      await client.delete(`/tenant/{tenant}/locations/${input.id}/notes/${input.noteId}`);
      return {
        success: true,
        message: "Location note deleted successfully",
      };
    },
  });

  registerApiTool(registry, {
    name: "crm_locations_contacts_list",
    domain: "crm",
    operation: "read",
    description: "List one page of contacts attached to a known service location. Use crm_locations_contacts_modified_list for cross-location incremental contact queries.",
    schema: locationContactsListSchema.shape,
    request: (input) => client.get(
      `/tenant/{tenant}/locations/${input.id}/contacts`,
      buildParams({
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "crm_locations_contacts_create",
    domain: "crm",
    operation: "write",
    description: "Create a contact for a location",
    schema: locationCreateContactSchema,
    request: ({ id, ...body }) => client.post(
      `/tenant/{tenant}/locations/${id}/contacts`, body,
    ),
  });

  registerApiTool(registry, {
    name: "crm_locations_contacts_delete",
    domain: "crm",
    operation: "delete",
    description: "Delete a location contact",
    schema: locationContactIdSchema.shape,
    request: async (input) => {
      await client.delete(`/tenant/{tenant}/locations/${input.id}/contacts/${input.contactId}`);
      return {
        success: true,
        message: "Location contact deleted successfully",
      };
    },
  });

  registerApiTool(registry, {
    name: "crm_locations_contacts_update",
    domain: "crm",
    operation: "write",
    description: "Patch a location contact",
    schema: locationUpdateContactSchema,
    request: ({ id, contactId, ...body }) => client.patch(
      `/tenant/{tenant}/locations/${id}/contacts/${contactId}`, body,
    ),
  });

  registry.register({
    name: "crm_locations_contacts_modified_list",
    domain: "crm",
    operation: "read",
    description: "List one page of location contacts. Use locationIds alone for a lookup, or supply modifiedOnOrAfter, modifiedBefore, or both for an incremental sync. ServiceTitan can reject location IDs combined with modified dates. Use crm_locations_contacts_list for one known location.",
    schema: locationModifiedContactsListSchema.shape,
    handler: async (params) => {
      const input = params as z.infer<typeof locationModifiedContactsListSchema>;

      if (!input.locationIds?.trim() && input.modifiedBefore === undefined && input.modifiedOnOrAfter === undefined) {
        return toolError("Provide locationIds or a modified date bound (modifiedBefore or modifiedOnOrAfter) to list contacts.");
      }

      try {
        const data = await client.get(
          "/tenant/{tenant}/locations/contacts",
          buildParams({
            page: input.page,
            pageSize: input.pageSize,
            includeTotal: input.includeTotal,
            modifiedBefore: input.modifiedBefore,
            modifiedOnOrAfter: input.modifiedOnOrAfter,
            locationIds: input.locationIds,
            createdBefore: input.createdBefore,
            createdOnOrAfter: input.createdOnOrAfter,
          }),
        );

        return toolResult(data);
      } catch (error: unknown) {
        return toolError(error);
      }
    },
  });

  registerApiTool(registry, {
    name: "crm_locations_tags_create",
    domain: "crm",
    operation: "write",
    description: "Create a tag assignment for a location",
    schema: locationTagSchema.shape,
    request: (input) => client.post(
      `/tenant/{tenant}/locations/${input.id}/tags/${input.tagTypeId}`,
    ),
  });

  registerApiTool(registry, {
    name: "crm_locations_tags_delete",
    domain: "crm",
    operation: "delete",
    description: "Delete a tag assignment from a location",
    schema: locationTagSchema.shape,
    request: async (input) => {
      await client.delete(`/tenant/{tenant}/locations/${input.id}/tags/${input.tagTypeId}`);
      return {
        success: true,
        message: "Location tag deleted successfully",
      };
    },
  });

  registerApiTool(registry, {
    name: "crm_locations_custom_field_types_list",
    domain: "crm",
    operation: "read",
    description: "List one page of custom-field type definitions available to locations, with created and modified date filters. This returns field metadata, not values for one location.",
    schema: locationCustomFieldTypesSchema.shape,
    request: (input) => client.get(
      "/tenant/{tenant}/locations/custom-fields",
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
    name: "crm_location_labor_types_list",
    domain: "crm",
    operation: "read",
    description: "List one page of labor-type assignment records for specified location IDs, optionally filtered by active state or creation time. Use this to determine which labor types apply across known service locations.",
    schema: locationLaborTypesListSchema.shape,
    request: (input) => client.get(
      "/tenant/{tenant}/locations/rates",
      buildParams({
        locationIds: input.locationIds,
        createdBefore: input.createdBefore,
        createdOnOrAfter: input.createdOnOrAfter,
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        active: input.active,
        sort: input.sort,
      }),
    ),
  });
}
