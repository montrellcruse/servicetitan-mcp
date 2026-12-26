import { z } from "../../schema.js";

import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { executeReport, type ReportKey } from "./report-executor.js";
import { toolError, toolResult } from "../../utils.js";
import { countWeekdaysInclusive, fetchWithWarning, toDateRange } from "./helpers.js";
import { buildScorecards, type TechnicianReports } from "./technician-scorecards.js";
import { businessUnitFilter, technicianFilter } from "./resolvers.js";

const technicianScorecardSchema = z.object({
  startDate: z.string().describe("Start date (YYYY-MM-DD)"),
  endDate: z.string().describe("End date (YYYY-MM-DD)"),
  technicianId: z.number().int().optional().describe("Single technician (omit for all)"),
  technicianName: z.string().optional().describe("Single technician by name (resolved via cache, e.g. 'John'). Alternative to technicianId."),
  businessUnitId: z.number().int().optional().describe("Filter by business unit"),
  businessUnitName: z.string().optional().describe("Filter by business unit name (resolved via cache, e.g. 'HVAC'). Alternative to businessUnitId."),
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .optional()
    .describe("Max technicians to return, ranked by completed revenue when available (default 25, max 50)"),
  includeExtendedMetrics: z.boolean().optional().default(false).describe("Include memberships sold and sales from technician and marketing leads by running Reports 171, 173, and 174. Default: false."),
});

async function fetchReports(
  client: ServiceTitanClient,
  bindings: ToolRegistrar["reportBindings"],
  input: z.output<typeof technicianScorecardSchema>,
  businessUnitId: number | undefined,
  warnings: string[],
): Promise<TechnicianReports> {
  const parameters = [
    { name: "From", value: input.startDate },
    { name: "To", value: input.endDate },
  ];
  if (businessUnitId !== undefined) parameters.push({ name: "BusinessUnitId", value: String(businessUnitId) });

  const read = (key: ReportKey, metric: string) => fetchWithWarning(
    warnings,
    `Technician ${metric} report (Report ${key})`,
    () => executeReport(client, key, parameters, bindings),
    null,
  );
  const extended = input.includeExtendedMetrics;
  const [revenue, productivity, leadGeneration, memberships, salesFromTechLeads, salesFromMarketingLeads] =
    await Promise.all([
      read("168", "revenue"),
      read("170", "productivity"),
      read("169", "lead generation"),
      extended ? read("171", "memberships") : null,
      extended ? read("173", "sales from tech leads") : null,
      extended ? read("174", "sales from marketing leads") : null,
    ]);
  return { revenue, productivity, leadGeneration, memberships, salesFromTechLeads, salesFromMarketingLeads };
}

export function registerIntelligenceTechnicianPerformanceTool(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registry.register({
    name: "intel_technician_scorecard",
    domain: "intelligence",
    operation: "read",
    optionalReadinessDomains: ["people", "settings"],
    reports: { required: ["168", "169", "170"], optional: ["171", "173", "174"] },
    description:
      "Build a technician scorecard for the selected date range from ServiceTitan technician reports. Returns revenue, converted jobs, opportunities, conversion, productivity, recalls, upsells, and lead-generation metrics; includeExtendedMetrics adds membership and tech/marketing-lead sales reports. Filter by technician or business unit. Results rank by Report 168 completed revenue before applying limit; converted jobs are distinct from completed jobs, which this scorecard does not measure. Report calls may wait for per-report/client spacing, and partial source failures are returned in _warnings." +
      '\n\nExamples:\n- "How are our techs performing this month?" -> startDate="2026-03-01", endDate="2026-04-01"\n- "Show me Andrew\'s numbers for Q1" -> startDate="2026-01-01", endDate="2026-04-01", technicianName="Andrew"\n- "Who is our top performer this year?" -> startDate="2026-01-01", endDate="2026-03-10"',
    schema: technicianScorecardSchema.shape,
    handler: async (params) => {
      try {
        const input = technicianScorecardSchema.parse(params);
        const { start, end } = toDateRange(input.startDate, input.endDate, registry.timezone);
        const workingDays = countWeekdaysInclusive(start, end, registry.timezone);
        const warnings: string[] = [];
        const maxTechnicians = input.limit ?? 25;

        const effectiveTechId = await technicianFilter(client, input, warnings);

        const effectiveBuId = await businessUnitFilter(client, input, warnings);

        const reports = await fetchReports(client, registry.reportBindings, input, effectiveBuId, warnings);
        const { cards, averages } = buildScorecards(reports, workingDays, effectiveTechId);
        if (cards.length > maxTechnicians) {
          warnings.push(
            `Limited to ${maxTechnicians} of ${cards.length} technicians. Use 'limit' param to increase (max 50) or 'technicianId' for a specific tech.`,
          );
        }

        const result: Record<string, unknown> = {
          period: {
            start: input.startDate,
            end: input.endDate,
          },
          technicians: cards.slice(0, maxTechnicians),
          rankedBy: reports.revenue ? "revenue" : null,
          teamAverages: averages,
          metricDefinitions: {
            revenue: "CompletedRevenue from technician Report 168.",
            jobsCompleted: "Actual completed-job counts and jobsPerDay are unavailable in the selected scorecard reports.",
            convertedJobsPerWeekday: "Report 168 converted jobs divided by weekdays in the selected window.",
          },
        };

        if (warnings.length > 0) {
          result._warnings = warnings;
        }

        return toolResult(result, { shape: true });
      } catch (error: unknown) {
        return toolError(error);
      }
    },
  });
}
