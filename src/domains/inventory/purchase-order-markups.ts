import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { officialRequestSchema } from "../../contracts/index.js";
import { buildParams, dateFilterParams, paginationParams, sortParam } from "../../utils.js";
const purchaseOrderMarkupPayloadSchema = officialRequestSchema("PurchaseOrdersMarkup_Create") as z.AnyZodObject;

const purchaseOrderMarkupIdSchema = z.object({
  id: z.number().int().describe("Purchase order markup ID"),
});

const purchaseOrderMarkupUpdateSchema = (officialRequestSchema("PurchaseOrdersMarkup_Update") as z.AnyZodObject).extend({
  id: z.number().int().describe("Purchase order markup ID"),
});

const purchaseOrderMarkupsListSchema = dateFilterParams(
  paginationParams(
    z
      .object({
        ids: z
          .string()
          .optional()
          .describe("Comma-separated purchase order markup IDs (maximum 50)"),
      })
      .extend(sortParam(["Id", "From", "To", "Percent"])),
  ),
);

export function registerPurchaseOrderMarkupTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
) {
  registerApiTool(registry, {
    name: "inventory_purchase_order_markups_create",
    domain: "inventory",
    operation: "write",
    description: "Create a purchase order markup",
    schema: purchaseOrderMarkupPayloadSchema,
    request: (input) => client.post(
      "/tenant/{tenant}/purchase-order-markups",
      input,
    ),
  });

  registerApiTool(registry, {
    name: "inventory_purchase_order_markups_get",
    domain: "inventory",
    operation: "read",
    description: "Retrieve a purchase order markup by its ServiceTitan ID. Returns the single upstream record without pagination; use inventory_purchase_order_markups_list to search when the ID is unknown.",
    schema: purchaseOrderMarkupIdSchema,
    request: ({ id }) => client.get(`/tenant/{tenant}/purchase-order-markups/${id}`),
  });

  registerApiTool(registry, {
    name: "inventory_purchase_order_markups_list",
    domain: "inventory",
    operation: "read",
    description: "List one requested page of purchase-order markup definitions, filterable by IDs and created or modified timestamps. Use inventory_purchase_order_markups_get for one known markup ID; use inventory_purchase_orders_list for purchase-order transactions.",
    schema: purchaseOrderMarkupsListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/purchase-order-markups",
      buildParams({
        ids: input.ids,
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
    name: "inventory_purchase_order_markups_update",
    domain: "inventory",
    operation: "write",
    description: "Update a purchase order markup",
    schema: purchaseOrderMarkupUpdateSchema,
    request: ({ id, ...payload }) => client.patch(
      `/tenant/{tenant}/purchase-order-markups/${id}`,
      payload,
    ),
  });

  registerApiTool(registry, {
    name: "inventory_purchase_order_markups_delete",
    domain: "inventory",
    operation: "delete",
    description: "Delete a purchase order markup",
    schema: purchaseOrderMarkupIdSchema,
    request: async ({ id }) => {
      await client.delete(`/tenant/{tenant}/purchase-order-markups/${id}`);
      return { success: true, message: "Purchase order markup deleted" };
    },
  });
}
