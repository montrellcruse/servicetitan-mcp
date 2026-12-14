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
import { equipmentPayloadSchema } from "./schemas.js";

const equipmentListSchema = dateFilterParams(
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

export function registerEquipmentTools(client: ServiceTitanClient, registry: ToolRegistrar): void {
  registerApiTool(registry, {
    name: "pricebook_equipment_list",
    domain: "pricebook",
    operation: "read",
    description: "List one requested page of equipment pricebook items using IDs, active state, created or modified timestamps, and external-data mappings. Use pricebook_equipment_get for a known pricebook item; use installed-equipment tools for equipment attached to customer locations.",
    schema: equipmentListSchema.shape,
    request: (input) => client.get(`/tenant/{tenant}/equipment`, buildParams(input)),
  });

  registerApiTool(registry, {
    name: "pricebook_equipment_get",
    domain: "pricebook",
    operation: "read",
    description: "Retrieve equipment item by its ServiceTitan ID. Returns the single upstream record without pagination; use pricebook_equipment_list to search when the ID is unknown.",
    schema: {
      id: z.number().int().describe("Equipment ID"),
      externalDataApplicationGuid: z
        .string()
        .uuid()
        .optional()
        .describe("External data application GUID"),
    },
    request: ({ id, externalDataApplicationGuid }) => client.get(
      `/tenant/{tenant}/equipment/${id}`,
      buildParams({ externalDataApplicationGuid }),
    ),
  });

  registerApiTool(registry, {
    name: "pricebook_equipment_update",
    domain: "pricebook",
    operation: "write",
    description: "Update equipment item",
    schema: {
      id: z.number().int().describe("Equipment ID"),
      body: equipmentPayloadSchema.partial().describe("Equipment update payload"),
    },
    request: ({ id, body }) => client.patch(`/tenant/{tenant}/equipment/${id}`, buildParams(body)),
  });

  registerApiTool(registry, {
    name: "pricebook_equipment_delete",
    domain: "pricebook",
    operation: "delete",
    description: "Delete equipment item",
    schema: {
      id: z.number().int().describe("Equipment ID"),
    },
    request: async ({ id }) => {
      await client.delete(`/tenant/{tenant}/equipment/${id}`);
      return { success: true, message: "Equipment deleted successfully." };
    },
  });
}
