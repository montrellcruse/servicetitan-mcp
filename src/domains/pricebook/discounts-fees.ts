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
import { discountAndFeePayloadSchema } from "./schemas.js";

const discountAndFeeUpdateSchema = discountAndFeePayloadSchema
  .partial()
  .describe("Discount and fee update payload");

const discountAndFeeListSchema = dateFilterParams(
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

export function registerDiscountAndFeeTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "pricebook_discounts_fees_get",
    domain: "pricebook",
    operation: "read",
    description: "Retrieve a discount or fee by its ServiceTitan ID. Returns the single upstream record without pagination; use pricebook_discounts_fees_list to search when the ID is unknown.",
    schema: {
      id: z.number().int().describe("Discount/Fee ID"),
      externalDataApplicationGuid: z
        .string()
        .uuid()
        .optional()
        .describe("External data application GUID"),
    },
    request: ({ id, externalDataApplicationGuid }) => client.get(
      `/tenant/{tenant}/discounts-and-fees/${id}`,
      buildParams({ externalDataApplicationGuid }),
    ),
  });

  registerApiTool(registry, {
    name: "pricebook_discounts_fees_list",
    domain: "pricebook",
    operation: "read",
    description: "List one requested page of pricebook discount and fee items using IDs, active state, created or modified timestamps, and external-data mappings. Use pricebook_discounts_fees_get for a known item; membership-type discounts are a separate plan-level benefit.",
    schema: discountAndFeeListSchema.shape,
    request: (input) => client.get(`/tenant/{tenant}/discounts-and-fees`, buildParams(input)),
  });

  registerApiTool(registry, {
    name: "pricebook_discounts_fees_create",
    domain: "pricebook",
    operation: "write",
    description: "Create a discount or fee",
    schema: {
      body: discountAndFeePayloadSchema.describe("Discount and fee create payload"),
    },
    request: ({ body }) => client.post(`/tenant/{tenant}/discounts-and-fees`, buildParams(body)),
  });

  registerApiTool(registry, {
    name: "pricebook_discounts_fees_update",
    domain: "pricebook",
    operation: "write",
    description: "Update a discount or fee",
    schema: {
      id: z.number().int().describe("Discount/Fee ID"),
      body: discountAndFeeUpdateSchema,
    },
    request: ({ id, body }) => client.patch(
      `/tenant/{tenant}/discounts-and-fees/${id}`,
      buildParams(body),
    ),
  });

  registerApiTool(registry, {
    name: "pricebook_discounts_fees_delete",
    domain: "pricebook",
    operation: "delete",
    description: "Delete a discount or fee",
    schema: {
      id: z.number().int().describe("Discount/Fee ID"),
    },
    request: async ({ id }) => {
      await client.delete(`/tenant/{tenant}/discounts-and-fees/${id}`);
      return { success: true, message: "Discount and fee deleted successfully." };
    },
  });
}
