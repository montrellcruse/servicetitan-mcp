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
import { materialCreateInputSchema, materialUpdateInputSchema } from "./schemas.js";

const materialsListSchema = dateFilterParams(
  paginationParams(
    z.object({
      ...sortParam([
        "Id",
        "Code",
        "DisplayName",
        "CreatedOn",
        "ModifiedOn",
        "Price",
        "MemberPrice",
        "AddOnPrice",
        "AddOnMemberPrice",
        "MaterialsCost",
        "PrimaryVendor",
        "Cost",
        "Manufacturer",
        "Priority",
      ]),
      ...activeFilterParam(),
      ids: z.string().optional().describe("Comma-separated IDs (max 50)"),
      isOtherDirectCost: z
        .boolean()
        .optional()
        .describe("Filter by other direct cost materials"),
      costTypeIds: z.string().optional().describe("Comma-separated cost type IDs"),
      externalDataApplicationGuid: z
        .string()
        .uuid()
        .optional()
        .describe("External data application GUID"),
      externalDataKey: z.string().optional().describe("External data key filter"),
      externalDataValues: z.string().optional().describe("External data values filter"),
    }),
  ),
);

const materialsMarkupListSchema = paginationParams(
  z.object({
    sort: z
      .string()
      .optional()
      .describe("Sort expression for markups (+Field or -Field)"),
  }),
);

const materialsMarkupCreateSchema = z.object({
  from: z.number().describe("Start value for the markup range"),
  to: z.number().describe("End value for the markup range"),
  percent: z.number().describe("Markup percentage"),
});

const materialsMarkupUpdateSchema = z.object({
  from: z.number().optional().describe("Start value for the markup range"),
  to: z.number().optional().describe("End value for the markup range"),
  percent: z.number().optional().describe("Markup percentage"),
});

export function registerMaterialTools(client: ServiceTitanClient, registry: ToolRegistrar): void {
  registerApiTool(registry, {
    name: "pricebook_materials_create",
    domain: "pricebook",
    operation: "write",
    description: "Create a material pricebook item",
    schema: {
      body: materialCreateInputSchema.describe("Material create payload"),
    },
    request: ({ body }) => client.post(`/tenant/{tenant}/materials`, buildParams(body)),
  });

  registerApiTool(registry, {
    name: "pricebook_materials_get",
    domain: "pricebook",
    operation: "read",
    description: "Retrieve a material by its ServiceTitan ID. Returns the single upstream record without pagination; use pricebook_materials_list to search when the ID is unknown.",
    schema: {
      id: z.number().int().describe("Material ID"),
      externalDataApplicationGuid: z
        .string()
        .uuid()
        .optional()
        .describe("External data application GUID"),
    },
    request: ({ id, externalDataApplicationGuid }) => client.get(
      `/tenant/{tenant}/materials/${id}`,
      buildParams({ externalDataApplicationGuid }),
    ),
  });

  registerApiTool(registry, {
    name: "pricebook_materials_list",
    domain: "pricebook",
    operation: "read",
    description: "List one requested page of material pricebook items using IDs, cost-type IDs, other-direct-cost state, active state, timestamps, and external-data mappings. Use pricebook_materials_get for a known item, pricebook_materials_cost_types_list for cost metadata, or inventory tools for stock movement.",
    schema: materialsListSchema.shape,
    request: (input) => client.get(`/tenant/{tenant}/materials`, buildParams(input)),
  });

  registerApiTool(registry, {
    name: "pricebook_materials_delete",
    domain: "pricebook",
    operation: "delete",
    description: "Delete a material by ID",
    schema: {
      id: z.number().int().describe("Material ID"),
    },
    request: async ({ id }) => {
      await client.delete(`/tenant/{tenant}/materials/${id}`);
      return { success: true, message: "Material deleted successfully." };
    },
  });

  registerApiTool(registry, {
    name: "pricebook_materials_cost_types_list",
    domain: "pricebook",
    operation: "read",
    description: "List the material cost-type definitions available to pricebook material records; this operation has no filters or caller-managed paging. Use pricebook_materials_list for material items and inventory tools for stock transactions.",
    schema: {},
    request: () => client.get(`/tenant/{tenant}/materials/costtypes`),
  });

  registerApiTool(registry, {
    name: "pricebook_materials_markup_list",
    domain: "pricebook",
    operation: "read",
    description: "List one requested page of configured material markup ranges using paging, sorting, and total-count controls. Use pricebook_materials_markup_get for a known range ID; use pricebook_materials_list for the material items those pricing rules affect.",
    schema: materialsMarkupListSchema.shape,
    request: (input) => client.get(`/tenant/{tenant}/materialsmarkup`, buildParams(input)),
  });

  registerApiTool(registry, {
    name: "pricebook_materials_markup_create",
    domain: "pricebook",
    operation: "write",
    description: "Create a material markup range",
    schema: {
      body: materialsMarkupCreateSchema.describe("Material markup create payload"),
    },
    request: ({ body }) => client.post(`/tenant/{tenant}/materialsmarkup`, buildParams(body)),
  });

  registerApiTool(registry, {
    name: "pricebook_materials_markup_get",
    domain: "pricebook",
    operation: "read",
    description: "Retrieve a material markup range by its ServiceTitan ID. Returns the single upstream record without pagination; use pricebook_materials_markup_list to search when the ID is unknown.",
    schema: {
      id: z.number().int().describe("Material markup ID"),
    },
    request: ({ id }) => client.get(`/tenant/{tenant}/materialsmarkup/${id}`),
  });

  registerApiTool(registry, {
    name: "pricebook_materials_markup_update",
    domain: "pricebook",
    operation: "write",
    description: "Update a material markup range",
    schema: {
      id: z.number().int().describe("Material markup ID"),
      body: materialsMarkupUpdateSchema.describe("Material markup update payload"),
    },
    request: ({ id, body }) => client.put(`/tenant/{tenant}/materialsmarkup/${id}`, buildParams(body)),
  });

  registerApiTool(registry, {
    name: "pricebook_materials_update",
    domain: "pricebook",
    operation: "write",
    description: "Update a material pricebook item",
    schema: {
      id: z.number().int().describe("Material ID"),
      body: materialUpdateInputSchema.describe("Material update payload"),
    },
    request: ({ id, body }) => client.patch(`/tenant/{tenant}/materials/${id}`, buildParams(body)),
  });
}
