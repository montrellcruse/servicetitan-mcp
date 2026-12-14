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
import { categoryPayloadSchema } from "./schemas.js";

const categoryListSchema = dateFilterParams(
  paginationParams(
    z.object({
      ...sortParam(["Id", "Name"]),
      ...activeFilterParam(),
      categoryType: z
        .enum(["Services", "Materials"])
        .optional()
        .describe("Category type filter"),
    }),
  ),
);

const categoryUpdateSchema = categoryPayloadSchema.partial().describe("Category update payload");

export function registerCategoryTools(client: ServiceTitanClient, registry: ToolRegistrar): void {
  registerApiTool(registry, {
    name: "pricebook_categories_create",
    domain: "pricebook",
    operation: "write",
    description: "Create a pricebook category",
    schema: {
      body: categoryPayloadSchema.describe("Category create payload"),
    },
    request: ({ body }) => client.post(`/tenant/{tenant}/categories`, buildParams(body)),
  });

  registerApiTool(registry, {
    name: "pricebook_categories_get",
    domain: "pricebook",
    operation: "read",
    description: "Retrieve a pricebook category by its ServiceTitan ID. Returns the single upstream record without pagination; use pricebook_categories_list to search when the ID is unknown.",
    schema: {
      id: z.number().int().describe("Category ID"),
    },
    request: ({ id }) => client.get(`/tenant/{tenant}/categories/${id}`),
  });

  registerApiTool(registry, {
    name: "pricebook_categories_list",
    domain: "pricebook",
    operation: "read",
    description: "List one requested page of pricebook categories using category type, active state, and created or modified timestamps. Use pricebook_categories_get for one known category ID; use the service, material, or equipment list tool for sellable items.",
    schema: categoryListSchema.shape,
    request: (input) => client.get(`/tenant/{tenant}/categories`, buildParams(input)),
  });

  registerApiTool(registry, {
    name: "pricebook_categories_update",
    domain: "pricebook",
    operation: "write",
    description: "Update a pricebook category",
    schema: {
      id: z.number().int().describe("Category ID"),
      body: categoryUpdateSchema,
    },
    request: ({ id, body }) => client.patch(`/tenant/{tenant}/categories/${id}`, buildParams(body)),
  });

  registerApiTool(registry, {
    name: "pricebook_categories_delete",
    domain: "pricebook",
    operation: "delete",
    description: "Delete a pricebook category",
    schema: {
      id: z.number().int().describe("Category ID"),
    },
    request: async ({ id }) => {
      await client.delete(`/tenant/{tenant}/categories/${id}`);
      return { success: true, message: "Category deleted successfully." };
    },
  });
}
