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
const vendorPayloadSchema = officialRequestSchema("Vendors_Create") as z.AnyZodObject;

const vendorIdSchema = z.object({
  id: z.number().int().describe("Vendor ID"),
});

const vendorGetSchema = vendorIdSchema.extend({
  externalDataApplicationGuid: z
    .string()
    .uuid()
    .optional()
    .describe("External data application GUID for lookup"),
  externalDataKey: z
    .string()
    .optional()
    .describe("External data key used with externalDataValues"),
  externalDataValues: z
    .string()
    .optional()
    .describe("External data values used with externalDataKey"),
});

const vendorUpdateSchema = (officialRequestSchema("Vendors_Update") as z.AnyZodObject).extend({
  id: z.number().int().describe("Vendor ID"),
});

const vendorsListSchema = dateFilterParams(
  paginationParams(
    z
      .object({
        ids: z
          .array(z.number().int().describe("Vendor ID to include"))
          .optional()
          .describe("Collection of vendor IDs to filter by"),
        externalDataApplicationGuid: z
          .string()
          .uuid()
          .optional()
          .describe("External data application GUID for lookup"),
        externalDataKey: z
          .string()
          .optional()
          .describe("External data key used with externalDataValues"),
        externalDataValues: z
          .string()
          .optional()
          .describe("External data values used with externalDataKey"),
      })
      .extend(activeFilterParam())
      .extend(sortParam(["Id", "ModifiedOn", "CreatedOn"])),
  ),
);

export function registerVendorTools(client: ServiceTitanClient, registry: ToolRegistrar) {
  registerApiTool(registry, {
    name: "inventory_vendors_create",
    domain: "inventory",
    operation: "write",
    description: "Create a vendor",
    schema: vendorPayloadSchema,
    request: (input) => client.post("/tenant/{tenant}/vendors", input),
  });

  registerApiTool(registry, {
    name: "inventory_vendors_get",
    domain: "inventory",
    operation: "read",
    description: "Retrieve a vendor by its ServiceTitan ID. Returns the single upstream record without pagination; use inventory_vendors_list to search when the ID is unknown.",
    schema: vendorGetSchema,
    request: (input) => client.get(
      `/tenant/{tenant}/vendors/${input.id}`,
      buildParams({
        externalDataApplicationGuid: input.externalDataApplicationGuid,
        externalDataKey: input.externalDataKey,
        externalDataValues: input.externalDataValues,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "inventory_vendors_list",
    domain: "inventory",
    operation: "read",
    description: "List one requested page of inventory vendors using IDs, active state, created or modified timestamps, and external-data mapping filters. Use inventory_vendors_get for one known vendor; use inventory_purchase_orders_list for purchase-order records.",
    schema: vendorsListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/vendors",
      buildParams({
        ids: input.ids,
        active: input.active,
        externalDataApplicationGuid: input.externalDataApplicationGuid,
        externalDataKey: input.externalDataKey,
        externalDataValues: input.externalDataValues,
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
    name: "inventory_vendors_update",
    domain: "inventory",
    operation: "write",
    description: "Update a vendor",
    schema: vendorUpdateSchema,
    request: ({ id, ...payload }) => client.patch(
      `/tenant/{tenant}/vendors/${id}`,
      payload,
    ),
  });
}
