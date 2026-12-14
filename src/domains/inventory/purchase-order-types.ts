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
const purchaseOrderTypePayloadSchema = officialRequestSchema("PurchaseOrderTypes_Create") as z.AnyZodObject;

const purchaseOrderTypeUpdateSchema = (officialRequestSchema("PurchaseOrderTypes_Update") as z.AnyZodObject).extend({
  id: z.number().int().describe("Purchase order type ID"),
});

const purchaseOrderTypesListSchema = dateFilterParams(
  paginationParams(
    z
      .object({})
      .extend(activeFilterParam())
      .extend(sortParam(["Id", "ModifiedOn", "CreatedOn"])),
  ),
);

export function registerPurchaseOrderTypeTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
) {
  registerApiTool(registry, {
    name: "inventory_purchase_order_types_create",
    domain: "inventory",
    operation: "write",
    description: "Create a purchase order type",
    schema: purchaseOrderTypePayloadSchema,
    request: (input) => client.post(
      "/tenant/{tenant}/purchase-order-types",
      input,
    ),
  });

  registerApiTool(registry, {
    name: "inventory_purchase_order_types_update",
    domain: "inventory",
    operation: "write",
    description: "Update a purchase order type",
    schema: purchaseOrderTypeUpdateSchema,
    request: ({ id, ...payload }) => client.patch(
      `/tenant/{tenant}/purchase-order-types/${id}`,
      payload,
    ),
  });

  registerApiTool(registry, {
    name: "inventory_purchase_order_types_list",
    domain: "inventory",
    operation: "read",
    description: "List one requested page of purchase-order type definitions, with active-state and created or modified timestamp filters. Use this catalog to interpret order classifications; use inventory_purchase_orders_list for issued purchase-order records.",
    schema: purchaseOrderTypesListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/purchase-order-types",
      buildParams({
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
