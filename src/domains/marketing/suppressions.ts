import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { buildParams, paginationParams } from "../../utils.js";

const suppressionEmailSchema = z.object({
  email: z.string().email().describe("Suppression email address"),
});

const suppressionAddSchema = z.object({
  email: z.string().email().describe("Email address to suppress"),
  group_id: z.number().int().optional().describe("Suppression group ID"),
  reason: z.string().optional().describe("Suppression reason"),
});

const suppressionRemoveSchema = z.object({
  email: z.string().email().optional().describe("Email address to unsuppress"),
  group_id: z.number().int().optional().describe("Suppression group ID"),
  reason: z.string().optional().describe("Unsuppression reason"),
});

const suppressionsListSchema = paginationParams(z.object({}));

export function registerMarketingSuppressionTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "marketing_suppressions_list",
    domain: "marketing",
    operation: "read",
    description: "List suppressions",
    schema: suppressionsListSchema.shape,
    request: (input) => client.get(
      "/tenant/{tenant}/suppressions",
      buildParams({
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "marketing_suppressions_get",
    domain: "marketing",
    operation: "read",
    description: "Get a suppression by email",
    schema: suppressionEmailSchema.shape,
    request: (input) => {
      const encodedEmail = encodeURIComponent(input.email);
      return client.get(`/tenant/{tenant}/suppressions/${encodedEmail}`);
    },
  });

  registerApiTool(registry, {
    name: "marketing_suppressions_remove",
    domain: "marketing",
    operation: "write",
    description: "Remove suppression records",
    schema: suppressionRemoveSchema.shape,
    request: (input) => {
      const hasPayload =
        input.email !== undefined || input.group_id !== undefined || input.reason !== undefined;
      return client.post(
        "/tenant/{tenant}/suppressions/unsuppress",
        hasPayload ? input : undefined,
      );
    },
  });

  registerApiTool(registry, {
    name: "marketing_suppressions_add",
    domain: "marketing",
    operation: "write",
    description: "Add a suppression",
    schema: suppressionAddSchema.shape,
    request: (input) => client.post("/tenant/{tenant}/suppressions/suppress", input),
  });
}
