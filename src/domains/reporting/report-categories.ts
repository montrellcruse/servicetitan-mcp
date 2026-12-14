import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { buildParams, paginationParams } from "../../utils.js";

const reportCategoryListSchema = paginationParams(z.object({}));

export function registerReportCategoryTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "reporting_report_categories_list",
    domain: "reporting",
    operation: "read",
    description: "List one requested page of report categories with paging and total-count controls. Start here to discover a category ID, then use reporting_reports_list for reports in that category and reporting_reports_get for a report parameter definition.",
    schema: reportCategoryListSchema.shape,
    request: (input) => client.get(`/tenant/{tenant}/report-categories`, buildParams(input)),
  });
}
