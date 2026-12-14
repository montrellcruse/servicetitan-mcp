import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";

const phoneNumbersShapeSchema = z.object({
  optOutType: z.enum(["Unknown", "Global", "Marketing", "Other"]),
  contact_numbers: z
    .array(z.string())
    .optional()
    .describe("Phone numbers to opt out (legacy naming)"),
  contactNumbers: z.array(z.string()).optional().describe("Phone numbers to opt out"),
});

const phoneNumbersLookupShapeSchema = z.object({
  contact_numbers: z
    .array(z.string())
    .optional()
    .describe("Phone numbers to lookup (legacy naming)"),
  contactNumbers: z.array(z.string()).optional().describe("Phone numbers to lookup"),
});

export function registerMarketingOptInOutTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "marketing_opt_in_outs_list",
    domain: "marketing",
    operation: "read",
    description: "Retrieve the tenant's marketing phone opt-out records from the v3 opt-in/out endpoint. This operation accepts no filters or pagination inputs.",
    schema: {},
    request: () => client.get("/v3/tenant/{tenant}/optinouts/optouts"),
  });

  registerApiTool(registry, {
    name: "marketing_opt_in_outs_create",
    domain: "marketing",
    operation: "write",
    description: "Create opt-out records for phone numbers",
    schema: phoneNumbersShapeSchema.shape,
    request: (input) => client.post("/v3/tenant/{tenant}/optinouts/optouts", {
      optOutType: input.optOutType,
      contactNumbers: input.contact_numbers ?? input.contactNumbers ?? [],
    }),
  });

  registerApiTool(registry, {
    name: "marketing_opt_in_outs_lookup_create",
    domain: "marketing",
    operation: "write",
    description: "Lookup opt-out records for phone numbers",
    schema: phoneNumbersLookupShapeSchema.shape,
    request: (input) => client.post(
      "/v3/tenant/{tenant}/optinouts/optouts/getlist",
      input.contact_numbers ?? input.contactNumbers,
    ),
  });
}
