import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { activeFilterParam, buildParams, paginationParams, optionalBody } from "../../utils.js";

const templateIdSchema = z.object({
  id: z.number().int().describe("Template ID"),
});

const estimateTemplateItemSchema = z.object({
  id: z
    .number()
    .int()
    .nullable()
    .optional()
    .describe("Existing template item ID to update; omit or null to create a new item"),
  skuId: z.number().int().describe("Pricebook SKU ID"),
  skuType: z
    .enum(["Service", "Material", "Equipment", "PriceModifier"])
    .describe("Pricebook SKU type"),
  description: z.string().nullable().optional().describe("Item description"),
  quantity: z.number().describe("Item quantity"),
  unitPrice: z
    .number()
    .nullable()
    .optional()
    .describe("Unit price. Required by ServiceTitan for Static estimate templates."),
  isAddOn: z.boolean().describe("Whether the item is an add-on"),
  chargeable: z.boolean().nullable().optional().describe("Whether the item is chargeable"),
  allowDiscounts: z
    .boolean()
    .nullable()
    .optional()
    .describe("Whether discounts are allowed for the item"),
  unitCost: z.number().nullable().optional().describe("Unit cost"),
  memo: z.string().nullable().optional().describe("Item memo"),
  parentItemId: z.number().int().nullable().optional().describe("Parent item ID"),
  itemGroupParentId: z
    .number()
    .int()
    .nullable()
    .optional()
    .describe("Item group parent ID"),
  itemGroupName: z.string().nullable().optional().describe("Item group name"),
  projectLabels: z
    .string()
    .nullable()
    .optional()
    .describe("Project labels. Empty string clears labels; null leaves labels unchanged."),
});

const estimateTemplateListSchema = paginationParams(
  z.object({
    ...activeFilterParam(),
    modifiedBefore: z.string().datetime({ offset: true }).optional().describe("Return templates modified before this UTC timestamp"),
    modifiedOnOrAfter: z.string().datetime({ offset: true }).optional().describe("Return templates modified on or after this UTC timestamp"),
  }),
);

const estimateTemplatePayloadSchema = z.object({
  name: z.string().optional().describe("Estimate template name"),
  internalName: z.string().optional().describe("Internal estimate template name"),
  summary: z
    .string()
    .nullable()
    .optional()
    .describe("Template summary. For PATCH, omit or null to leave unchanged."),
  mode: z.enum(["Dynamic", "Static"]).optional().describe("Estimate template mode"),
  active: z.boolean().optional().describe("Whether the template is active"),
  businessUnitId: z
    .number()
    .int()
    .nullable()
    .optional()
    .describe("Business unit ID. For PATCH, omit or null to leave unchanged."),
  items: z
    .array(estimateTemplateItemSchema)
    .optional()
    .describe("Template items. For PATCH, providing this list replaces all existing items; omit to preserve."),
});

const estimateTemplateCreateSchema = estimateTemplatePayloadSchema.extend({
  name: z.string().describe("Estimate template name"),
  internalName: z.string().describe("Internal estimate template name"),
  mode: z.enum(["Dynamic", "Static"]).describe("Estimate template mode"),
  items: z.array(estimateTemplateItemSchema).describe("Template items"),
});

const estimateTemplateUpdateSchema = templateIdSchema.extend(
  estimateTemplatePayloadSchema.shape,
);

const proposalTemplateAssignmentSchema = z.object({
  proposalTypeOptionId: z.number().int().describe("Proposal type option ID"),
  estimateTemplateId: z.number().int().describe("Estimate template ID"),
  order: z.number().int().describe("Assignment display order"),
});

const proposalTypeIdFilterSchema = {
  proposalTypeId: z.number().int().optional().describe("Filter by proposal type ID"),
};

const proposalTemplateListSchema = paginationParams(
  z.object({
    ...activeFilterParam(),
    ...proposalTypeIdFilterSchema,
    modifiedBefore: z.string().datetime({ offset: true }).optional().describe("Return templates modified before this UTC timestamp"),
    modifiedOnOrAfter: z.string().datetime({ offset: true }).optional().describe("Return templates modified on or after this UTC timestamp"),
  }),
);

const proposalTemplatePayloadSchema = z.object({
  name: z.string().optional().describe("Proposal template name"),
  description: z
    .string()
    .nullable()
    .optional()
    .describe("Proposal template description. For PATCH, omit or null to leave unchanged."),
  proposalTypeId: z.number().int().optional().describe("Proposal type ID"),
  status: z.enum(["Publish", "Draft"]).optional().describe("Proposal template status"),
  active: z.boolean().optional().describe("Whether the template is active"),
  businessUnitIds: z
    .array(z.number().int())
    .optional()
    .describe("Business unit IDs. For PATCH, providing this list replaces all existing assignments; empty list clears all."),
  estimateAssignments: z
    .array(proposalTemplateAssignmentSchema)
    .optional()
    .describe("Estimate assignments. For PATCH, providing this list replaces all existing assignments; empty list clears all."),
});

const proposalTemplateCreateSchema = proposalTemplatePayloadSchema.extend({
  name: z.string().describe("Proposal template name"),
  proposalTypeId: z.number().int().describe("Proposal type ID"),
  estimateAssignments: z
    .array(proposalTemplateAssignmentSchema)
    .describe("Estimate assignments"),
});

const proposalTemplateUpdateSchema = templateIdSchema.extend(
  proposalTemplatePayloadSchema.shape,
);

const proposalTypesListSchema = z.object({
  ...activeFilterParam(),
});

export function registerEstimateTemplateTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "estimates_estimate_templates_list",
    domain: "estimates",
    operation: "read",
    description: "List one requested page of estimate templates, filterable by active state and modified timestamps. Use estimates_estimate_templates_get for a known template ID; use estimates_list for customer estimates created from templates.",
    schema: estimateTemplateListSchema,
    request: (input) => client.get("/tenant/{tenant}/estimate-templates", buildParams(input)),
  });

  registerApiTool(registry, {
    name: "estimates_estimate_templates_get",
    domain: "estimates",
    operation: "read",
    description: "Retrieve an estimate template by its ServiceTitan ID. Returns the single upstream record without pagination; use estimates_estimate_templates_list to search when the ID is unknown.",
    schema: templateIdSchema,
    request: (input) => client.get(`/tenant/{tenant}/estimate-templates/${input.id}`),
  });

  registerApiTool(registry, {
    name: "estimates_estimate_templates_create",
    domain: "estimates",
    operation: "write",
    description: "Create an estimate template",
    schema: estimateTemplateCreateSchema,
    request: (input) => client.post(
      "/tenant/{tenant}/estimate-templates",
      buildParams(input),
    ),
  });

  registerApiTool(registry, {
    name: "estimates_estimate_templates_update",
    domain: "estimates",
    operation: "write",
    description: "Update an estimate template. Warning: items are full-replace when provided; omit items to preserve existing template items.",
    schema: estimateTemplateUpdateSchema,
    request: ({ id, ...body }) => client.patch(
      `/tenant/{tenant}/estimate-templates/${id}`,
      optionalBody(body),
    ),
  });

  registerApiTool(registry, {
    name: "estimates_estimate_templates_delete",
    domain: "estimates",
    operation: "delete",
    description: "Delete an estimate template by ID",
    schema: templateIdSchema,
    request: (input) => client.delete(`/tenant/{tenant}/estimate-templates/${input.id}`),
  });
}

export function registerProposalTemplateTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "estimates_proposal_templates_list",
    domain: "estimates",
    operation: "read",
    description: "List one requested page of proposal templates, filterable by active state, modified timestamps, and proposal type ID. Use estimates_proposal_templates_get for a known template and estimates_proposal_types_list to resolve the type filter.",
    schema: proposalTemplateListSchema,
    request: (input) => client.get("/tenant/{tenant}/proposal-templates", buildParams(input)),
  });

  registerApiTool(registry, {
    name: "estimates_proposal_templates_get",
    domain: "estimates",
    operation: "read",
    description: "Retrieve a proposal template by its ServiceTitan ID. Returns the single upstream record without pagination; use estimates_proposal_templates_list to search when the ID is unknown.",
    schema: templateIdSchema,
    request: (input) => client.get(`/tenant/{tenant}/proposal-templates/${input.id}`),
  });

  registerApiTool(registry, {
    name: "estimates_proposal_templates_create",
    domain: "estimates",
    operation: "write",
    description: "Create a proposal template",
    schema: proposalTemplateCreateSchema,
    request: (input) => client.post(
      "/tenant/{tenant}/proposal-templates",
      buildParams(input),
    ),
  });

  registerApiTool(registry, {
    name: "estimates_proposal_templates_update",
    domain: "estimates",
    operation: "write",
    description: "Update a proposal template. Warning: businessUnitIds and estimateAssignments are full-replace when provided; omit them to preserve existing assignments.",
    schema: proposalTemplateUpdateSchema,
    request: ({ id, ...body }) => client.patch(
      `/tenant/{tenant}/proposal-templates/${id}`,
      optionalBody(body),
    ),
  });

  registerApiTool(registry, {
    name: "estimates_proposal_templates_delete",
    domain: "estimates",
    operation: "delete",
    description: "Delete a proposal template by ID",
    schema: templateIdSchema,
    request: (input) => client.delete(`/tenant/{tenant}/proposal-templates/${input.id}`),
  });
}

export function registerProposalTypeTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "estimates_proposal_types_list",
    domain: "estimates",
    operation: "read",
    description: "List proposal-type definitions available for grouping and filtering proposal templates. Use estimates_proposal_templates_list to retrieve the templates that reference these types.",
    schema: proposalTypesListSchema,
    request: (input) => client.get("/tenant/{tenant}/proposal-types", buildParams(input)),
  });
}
