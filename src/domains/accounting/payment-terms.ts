import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { buildParams, dateFilterParams, paginationParams, sortParam } from "../../utils.js";

const paymentTermGetSchema = z.object({
  paymentTermId: z.number().int().describe("Payment term ID"),
});

const paymentTermsListSchema = paginationParams(
  dateFilterParams(
    z.object({
      ids: z.string().optional().describe("Comma-delimited payment term IDs (max 50)"),
      ...sortParam(["Id", "Name", "CreatedOn"]),
    }),
  ),
);

export function registerPaymentTermTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "accounting_payment_terms_get",
    domain: "accounting",
    operation: "read",
    description: "Retrieve a payment term by its ServiceTitan ID. Returns the single upstream record without pagination; use accounting_payment_terms_list to search when the ID is unknown.",
    schema: paymentTermGetSchema.shape,
    request: (input) => client.get(`/tenant/{tenant}/payment-terms/${input.paymentTermId}`),
  });

  registerApiTool(registry, {
    name: "accounting_payment_terms_list",
    domain: "accounting",
    operation: "read",
    description: "List one requested page of invoice payment-term definitions, filterable by IDs and created or modified timestamps. Use accounting_payment_terms_get for one known term; use accounting_invoices_list for invoice transactions.",
    schema: paymentTermsListSchema.shape,
    request: (input) => client.get(
      "/tenant/{tenant}/payment-terms",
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
}
