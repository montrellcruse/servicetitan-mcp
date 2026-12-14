import { registerApiTool } from "../../api-tool.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { pricebookBulkPayloadSchema } from "./schemas.js";

export function registerBulkTools(client: ServiceTitanClient, registry: ToolRegistrar): void {
  registerApiTool(registry, {
    name: "pricebook_bulk_create",
    domain: "pricebook",
    operation: "write",
    description: "Create or import bulk pricebook operations",
    schema: {
      body: pricebookBulkPayloadSchema.describe("Bulk create payload"),
    },
    request: ({ body }) => client.post(`/tenant/{tenant}/pricebook`, body),
  });

  registerApiTool(registry, {
    name: "pricebook_bulk_update",
    domain: "pricebook",
    operation: "write",
    description: "Update pricebook records in bulk",
    schema: {
      body: pricebookBulkPayloadSchema.optional().describe("Bulk update payload"),
    },
    request: ({ body }) => client.patch(`/tenant/{tenant}/pricebook`, body),
  });

}
