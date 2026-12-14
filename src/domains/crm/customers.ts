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

const customerAddressSchema = z.object({
  street: z.string().optional().describe("Street"),
  unit: z.string().optional().describe("Unit"),
  city: z.string().optional().describe("City"),
  state: z.string().optional().describe("State"),
  zip: z.string().optional().describe("Zip code"),
  country: z.string().optional().describe("Country"),
  latitude: z.number().optional().describe("Latitude"),
  longitude: z.number().optional().describe("Longitude"),
});

const customerCustomFieldSchema = z.object({
  typeId: z.number().int().optional().describe("Custom field type ID"),
  name: z.string().optional().describe("Custom field name"),
  value: z.string().optional().describe("Custom field value"),
});

const externalDataSchema = z.object({
  key: z.string().optional().describe("External data key"),
  value: z.string().optional().describe("External data value"),
});

const customerIdSchema = z.object({
  id: z.number().int().describe("Customer ID"),
});

const customerNoteIdSchema = z.object({
  id: z.number().int().describe("Customer ID"),
  noteId: z.number().int().describe("Note ID"),
});

const customerContactIdSchema = z.object({
  id: z.number().int().describe("Customer ID"),
  contactId: z.number().int().describe("Contact ID"),
});

const customerTagSchema = z.object({
  id: z.number().int().describe("Customer ID"),
  tagTypeId: z.number().int().describe("Tag type ID"),
});

const customerUpdatePayloadSchema = z.object({
  active: z.boolean().optional().describe("Customer active flag"),
  name: z.string().optional().describe("Customer name"),
  type: z.string().optional().describe("Customer type"),
  address: customerAddressSchema.optional().describe("Customer address"),
  customFields: z.array(customerCustomFieldSchema).optional().describe("Custom fields"),
  balance: z.number().optional().describe("Customer balance"),
  tagTypeIds: z.array(z.number().int()).optional().describe("Tag type IDs"),
  doNotMail: z.boolean().optional().describe("Do not mail flag"),
  doNotService: z.boolean().optional().describe("Do not service flag"),
  externalData: z.array(externalDataSchema).optional().describe("External data entries"),
});

const customerUpdateSchema = z.object({
  id: z.number().int().describe("Customer ID"),
  payload: customerUpdatePayloadSchema.optional().describe("Customer patch payload"),
});

const customerListSchema = dateFilterParams(
  paginationParams(
    z.object({
      ids: z.string().optional().describe("Comma-delimited customer IDs"),
      excludeAccountingChangesFromModifiedDateRange: z
        .boolean()
        .optional()
        .describe("Exclude accounting-only changes from modified date filters"),
      name: z.string().optional().describe("Filter by name"),
      street: z.string().optional().describe("Filter by street"),
      unit: z.string().optional().describe("Filter by unit"),
      city: z.string().optional().describe("Filter by city"),
      state: z.string().optional().describe("Filter by state"),
      zip: z.string().optional().describe("Filter by zip"),
      country: z.string().optional().describe("Filter by country"),
      latitude: z.number().optional().describe("Filter by latitude"),
      longitude: z.number().optional().describe("Filter by longitude"),
      phone: z.string().optional().describe("Filter by contact phone"),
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

const customerNotesListSchema = dateFilterParams(
  paginationParams(
    z.object({
      id: z.number().int().describe("Customer ID"),
    }),
  ),
);

const customerCreateNoteSchema = (officialRequestSchema("Customers_CreateNote") as z.ZodObject<z.ZodRawShape>).extend({ id: z.number().int() });
const customerCreateSchema = officialRequestSchema("Customers_Create") as z.ZodObject<z.ZodRawShape>;

const customerContactsListSchema = paginationParams(
  z.object({
    id: z.number().int().describe("Customer ID"),
  }),
);

const customerCreateContactSchema = (officialRequestSchema("Customers_CreateContact") as z.ZodObject<z.ZodRawShape>).extend({ id: z.number().int() });

const customerModifiedContactsListSchema = dateFilterParams(
  paginationParams(
    z.object({
      customerIds: z.string().optional().describe("Comma-delimited customer IDs"),
    }),
  ),
);

const customerCustomFieldTypesSchema = dateFilterParams(
  paginationParams(
    z.object({
      ...sortParam(["Id", "ModifiedOn", "CreatedOn"]),
    }),
  ),
);

export function registerCustomerTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "crm_customers_get",
    domain: "crm",
    operation: "read",
    description: "Retrieve one customer record by ID, including the customer data returned by ServiceTitan. Use crm_customers_list to search by name, address, phone, external data, activity, or date ranges.",
    schema: customerIdSchema.shape,
    request: (input) => client.get(`/tenant/{tenant}/customers/${input.id}`),
  });

  registerApiTool(registry, {
    name: "crm_customers_update",
    domain: "crm",
    operation: "write",
    description: "Patch a customer",
    schema: customerUpdateSchema.shape,
    request: (input) => client.patch(`/tenant/{tenant}/customers/${input.id}`, input.payload),
  });

  registerApiTool(registry, {
    name: "crm_customers_list",
    domain: "crm",
    operation: "read",
    description: "Search customers by IDs, name, address, phone, coordinates, external data, activity, or created and modified ranges. Returns one page; use crm_customers_get for a known ID.",
    schema: customerListSchema.shape,
    request: (input) => client.get(
      "/tenant/{tenant}/customers",
      buildParams({
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        sort: input.sort,
        ids: input.ids,
        createdBefore: input.createdBefore,
        createdOnOrAfter: input.createdOnOrAfter,
        modifiedBefore: input.modifiedBefore,
        modifiedOnOrAfter: input.modifiedOnOrAfter,
        excludeAccountingChangesFromModifiedDateRange:
          input.excludeAccountingChangesFromModifiedDateRange,
        name: input.name,
        street: input.street,
        unit: input.unit,
        city: input.city,
        state: input.state,
        zip: input.zip,
        country: input.country,
        latitude: input.latitude,
        longitude: input.longitude,
        phone: input.phone,
        active: input.active,
        externalDataApplicationGuid: input.externalDataApplicationGuid,
        externalDataKey: input.externalDataKey,
        externalDataValues: input.externalDataValues,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "crm_customers_notes_list",
    domain: "crm",
    operation: "read",
    description: "List one page of notes attached to a known customer, optionally filtered by created or modified timestamps. Requires the customer ID.",
    schema: customerNotesListSchema.shape,
    request: (input) => client.get(
      `/tenant/{tenant}/customers/${input.id}/notes`,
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
    name: "crm_customers_notes_create",
    domain: "crm",
    operation: "write",
    description: "Create a note for a customer",
    schema: customerCreateNoteSchema,
    request: ({ id, ...body }) => client.post(
      `/tenant/{tenant}/customers/${id}/notes`, body,
    ),
  });

  registerApiTool(registry, {
    name: "crm_customers_create",
    domain: "crm",
    operation: "write",
    description: "Create a customer",
    schema: customerCreateSchema,
    request: (input) => client.post(
      "/tenant/{tenant}/customers",
      input,
    ),
  });

  registerApiTool(registry, {
    name: "crm_customers_notes_delete",
    domain: "crm",
    operation: "delete",
    description: "Delete a customer note",
    schema: customerNoteIdSchema.shape,
    request: async (input) => {
      await client.delete(`/tenant/{tenant}/customers/${input.id}/notes/${input.noteId}`);
      return {
        success: true,
        message: "Customer note deleted successfully",
      };
    },
  });

  registerApiTool(registry, {
    name: "crm_customers_contacts_list",
    domain: "crm",
    operation: "read",
    description: "List one page of contacts attached to a known customer. Use crm_customers_contacts_modified_list for cross-customer incremental contact queries.",
    schema: customerContactsListSchema.shape,
    request: (input) => client.get(
      `/tenant/{tenant}/customers/${input.id}/contacts`,
      buildParams({
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "crm_customers_contacts_delete",
    domain: "crm",
    operation: "delete",
    description: "Delete a customer contact",
    schema: customerContactIdSchema.shape,
    request: async (input) => {
      await client.delete(`/tenant/{tenant}/customers/${input.id}/contacts/${input.contactId}`);
      return {
        success: true,
        message: "Customer contact deleted successfully",
      };
    },
  });

  registerApiTool(registry, {
    name: "crm_customers_contacts_create",
    domain: "crm",
    operation: "write",
    description: "Create a customer contact",
    schema: customerCreateContactSchema,
    request: ({ id, ...body }) => client.post(
      `/tenant/{tenant}/customers/${id}/contacts`, body,
    ),
  });

  registerApiTool(registry, {
    name: "crm_customers_tags_create",
    domain: "crm",
    operation: "write",
    description: "Create a tag assignment for a customer",
    schema: customerTagSchema.shape,
    request: (input) => client.post(
      `/tenant/{tenant}/customers/${input.id}/tags/${input.tagTypeId}`,
    ),
  });

  registry.register({
    name: "crm_customers_contacts_modified_list",
    domain: "crm",
    operation: "read",
    description: "List one page of customer contacts. Use customerIds alone for a lookup, or supply modifiedOnOrAfter, modifiedBefore, or both for an incremental sync. ServiceTitan can reject customer IDs combined with modified dates. Use crm_customers_contacts_list for one known customer.",
    schema: customerModifiedContactsListSchema.shape,
    handler: async (params) => {
      const input = params as z.infer<typeof customerModifiedContactsListSchema>;

      if (!input.customerIds?.trim() && input.modifiedBefore === undefined && input.modifiedOnOrAfter === undefined) {
        return toolError("Provide customerIds or a modified date bound (modifiedBefore or modifiedOnOrAfter) to list contacts.");
      }

      try {
        const data = await client.get(
          "/tenant/{tenant}/customers/contacts",
          buildParams({
            page: input.page,
            pageSize: input.pageSize,
            includeTotal: input.includeTotal,
            modifiedBefore: input.modifiedBefore,
            modifiedOnOrAfter: input.modifiedOnOrAfter,
            customerIds: input.customerIds,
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
    name: "crm_customers_tags_delete",
    domain: "crm",
    operation: "delete",
    description: "Delete a tag assignment from a customer",
    schema: customerTagSchema.shape,
    request: async (input) => {
      await client.delete(`/tenant/{tenant}/customers/${input.id}/tags/${input.tagTypeId}`);
      return {
        success: true,
        message: "Customer tag deleted successfully",
      };
    },
  });

  registerApiTool(registry, {
    name: "crm_customers_custom_field_types_list",
    domain: "crm",
    operation: "read",
    description: "List one page of custom-field type definitions available to customers, with created and modified date filters. This returns field metadata, not values for one customer.",
    schema: customerCustomFieldTypesSchema.shape,
    request: (input) => client.get(
      "/tenant/{tenant}/customers/custom-fields",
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
}
