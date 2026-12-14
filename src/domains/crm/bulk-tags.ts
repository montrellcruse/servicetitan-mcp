import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { officialRequestSchema } from "../../contracts/index.js";
const bulkTagsAddSchema = officialRequestSchema("BulkTags_AddTags") as z.ZodObject<z.ZodRawShape>;

export function registerBulkTagTools(client: ServiceTitanClient, registry: ToolRegistrar): void {
  registerApiTool(registry, {
    name: "crm_bulk_tags_add_tags",
    domain: "crm",
    operation: "write",
    description: "Add bulk tags",
    schema: bulkTagsAddSchema,
    request: (input) => client.put("/tenant/{tenant}/tags", input),
  });

  registerApiTool(registry, {
    name: "crm_bulk_tags_remove_tags",
    domain: "crm",
    operation: "delete",
    description: "Remove bulk tags",
    schema: {},
    request: () => client.delete("/tenant/{tenant}/tags"),
  });
}
