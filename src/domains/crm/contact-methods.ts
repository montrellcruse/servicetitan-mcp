import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { buildParams, dateFilterParams, paginationParams, sortParam } from "../../utils.js";

const contactMethodPathSchema = z.object({
  contactId: z.string().uuid().describe("Contact ID"),
  contactMethodId: z.string().uuid().describe("Contact method ID"),
});

const contactMethodPayloadSchema = z.object({
  referenceId: z.string().optional().describe("External reference ID"),
  type: z.string().optional().describe("Contact method type"),
  value: z.string().optional().describe("Contact method value"),
  memo: z.string().optional().describe("Contact method memo"),
});

const createContactMethodSchema = z.object({
  contactId: z.string().uuid().describe("Contact ID"),
  type: z.string().describe("Contact method type"),
  value: z.string().describe("Contact method value"),
  memo: z.string().optional().describe("Contact method memo"),
});

const listContactMethodsSchema = dateFilterParams(
  paginationParams(
    z.object({
      contactId: z.string().uuid().describe("Contact ID"),
      referenceId: z.string().optional().describe("Reference ID filter"),
      type: z.string().optional().describe("Contact method type filter"),
      value: z.string().optional().describe("Contact method value filter"),
      ...sortParam(["Id", "ModifiedOn", "CreatedOn"]),
    }),
  ),
);

const updateContactMethodSchema = z.object({
  contactId: z.string().uuid().describe("Contact ID"),
  contactMethodId: z.string().uuid().describe("Contact method ID"),
  payload: z
    .object({
      value: z.string().optional().describe("Contact method value"),
      memo: z.string().optional().describe("Contact method memo"),
    })
    .optional()
    .describe("Contact method patch payload"),
});

const upsertContactMethodSchema = z.object({
  contactId: z.string().uuid().describe("Contact ID"),
  contactMethodId: z.string().uuid().describe("Contact method ID"),
  payload: contactMethodPayloadSchema
    .optional()
    .describe("Contact method replace payload"),
});

export function registerContactMethodTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "crm_contact_methods_get",
    domain: "crm",
    operation: "read",
    description: "Retrieve one contact-method record using its parent contact UUID and contact-method UUID. Use crm_contact_methods_list to search that contact's methods when the method ID is unknown.",
    schema: contactMethodPathSchema.shape,
    request: (input) => client.get(
      `/tenant/{tenant}/contacts/${input.contactId}/contact-methods/${input.contactMethodId}`,
    ),
  });

  registerApiTool(registry, {
    name: "crm_contact_methods_create",
    domain: "crm",
    operation: "write",
    description: "Create a contact method",
    schema: createContactMethodSchema.shape,
    request: (input) => client.post(
      `/tenant/{tenant}/contacts/${input.contactId}/contact-methods`,
      {
        type: input.type,
        value: input.value,
        memo: input.memo,
      },
    ),
  });

  registerApiTool(registry, {
    name: "crm_contact_methods_list",
    domain: "crm",
    operation: "read",
    description: "Search one contact's phone, email, or other contact methods by reference, type, value, or date filters. Returns one page and requires contactId.",
    schema: listContactMethodsSchema.shape,
    request: (input) => client.get(
      `/tenant/{tenant}/contacts/${input.contactId}/contact-methods`,
      buildParams({
        referenceId: input.referenceId,
        type: input.type,
        value: input.value,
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
    name: "crm_contact_methods_update",
    domain: "crm",
    operation: "write",
    description: "Patch a contact method",
    schema: updateContactMethodSchema.shape,
    request: (input) => client.patch(
      `/tenant/{tenant}/contacts/${input.contactId}/contact-methods/${input.contactMethodId}`,
      input.payload,
    ),
  });

  registerApiTool(registry, {
    name: "crm_contact_methods_upsert",
    domain: "crm",
    operation: "write",
    description: "Replace a contact method",
    schema: upsertContactMethodSchema.shape,
    request: (input) => client.put(
      `/tenant/{tenant}/contacts/${input.contactId}/contact-methods/${input.contactMethodId}`,
      input.payload,
    ),
  });

  registerApiTool(registry, {
    name: "crm_contact_methods_delete",
    domain: "crm",
    operation: "delete",
    description: "Delete a contact method",
    schema: contactMethodPathSchema.shape,
    request: async (input) => {
      await client.delete(
        `/tenant/{tenant}/contacts/${input.contactId}/contact-methods/${input.contactMethodId}`,
      );
      return {
        success: true,
        message: "Contact method deleted successfully",
      };
    },
  });
}
