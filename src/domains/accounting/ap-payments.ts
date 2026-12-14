import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { buildParams, dateFilterParams, paginationParams, sortParam } from "../../utils.js";

const apPaymentsListSchema = dateFilterParams(
  paginationParams(
    z.object({
      ids: z
        .string()
        .optional()
        .describe("Comma-delimited AP payment IDs (max 50)"),
      ...sortParam(["Id", "CreatedOn", "ModifiedOn"]),
    }),
  ),
);

const apPaymentsMarkAsExportedSchema = z.object({
  items: z
    .array(z.object({
      apPaymentId: z.number().int().describe("AP payment ID"),
      externalId: z.string().nullable().optional(),
      externalMessage: z.string().nullable().optional(),
    }))
    .min(1)
    .describe("AP payments to mark as exported (sent as the API's top-level array)"),
});

export function registerApPaymentTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "accounting_ap_payments_mark_as_exported",
    domain: "accounting",
    operation: "write",
    description: "Mark AP payments as exported",
    schema: apPaymentsMarkAsExportedSchema,
    request: (input) => client.post("/tenant/{tenant}/ap-payments/markasexported", input.items),
  });

  registerApiTool(registry, {
    name: "accounting_ap_payments_list",
    domain: "accounting",
    operation: "read",
    description: "List one requested page of vendor AP payments, filterable by payment IDs and created or modified timestamps. Use this for accounts-payable disbursements; use accounting_ap_credits_list for vendor credits and accounting_payments_list for customer receipts.",
    schema: apPaymentsListSchema.shape,
    request: (input) => client.get(
      "/tenant/{tenant}/ap-payments",
      buildParams({
        ids: input.ids,
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        createdBefore: input.createdBefore,
        createdOnOrAfter: input.createdOnOrAfter,
        modifiedBefore: input.modifiedBefore,
        modifiedOnOrAfter: input.modifiedOnOrAfter,
        sort: input.sort,
      }),
    ),
  });
}
