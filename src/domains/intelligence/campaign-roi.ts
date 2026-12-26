import { z } from "../../schema.js";

import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { toolError, toolResult } from "../../utils.js";
import {
  fetchAllPages,
  fetchWithWarning,
  firstValue,
  listId,
  round,
  safeDivide,
  toDateRange,
  toNumber,
  toText,
} from "./helpers.js";
import { claimCallId } from "./call-activity.js";
import { sumReport175TotalRevenue } from "./revenue.js";
import { executeReport, type ReportExecution } from "./report-executor.js";

const campaignPerformanceSchema = z.object({
  startDate: z.string().describe("Start date (YYYY-MM-DD)"),
  endDate: z.string().describe("End date (YYYY-MM-DD)"),
  campaignId: z.number().int().optional().describe("Single campaign (omit for all)"),
  limit: z
    .number()
    .int()
    .min(1)
    .max(50)
    .optional()
    .describe("Max campaigns to analyze (default 20, max 50)."),
});

type GenericRecord = Record<string, unknown>;

interface LeadGenerationByBusinessUnit {
  name: string;
  leadGenerationOpportunity: number;
  leadsSet: number;
  leadConversionRate: number;
  averageLeadSale: number;
  replacementOpportunity: number;
  replacementLeadsSet: number;
  replacementLeadConversionRate: number;
  membershipSales: number;
  adjustmentRevenue: number;
  totalRevenue: number;
  nonJobRevenue: number;
}

const PER_CAMPAIGN_REVENUE_WARNING =
  "Per-campaign revenue unavailable (ServiceTitan invoices API does not support campaign-level filtering). Total period revenue shown in totals only.";

type CampaignId = number | string;

function campaignName(campaign: GenericRecord, id: CampaignId): string {
  return toText(firstValue(campaign, ["name", "campaignName"])) ?? `Campaign ${id}`;
}

function countByCampaign(records: GenericRecord[]): Map<CampaignId, number> {
  const result = new Map<CampaignId, number>();

  for (const record of records) {
    const id = listId(firstValue(record, ["campaignId", "campaign.id", "leadCall.campaign.id"]));
    if (id === null) {
      continue;
    }

    result.set(id, (result.get(id) ?? 0) + 1);
  }

  return result;
}

function hasAnyLeadActivity(bu: LeadGenerationByBusinessUnit): boolean {
  return (
    bu.leadGenerationOpportunity !== 0 ||
    bu.leadsSet !== 0 ||
    bu.replacementOpportunity !== 0 ||
    bu.replacementLeadsSet !== 0 ||
    bu.membershipSales !== 0 ||
    bu.totalRevenue !== 0
  );
}

function parseLeadGenerationReport(report: ReportExecution | null): LeadGenerationByBusinessUnit[] {
  const rows = report?.data ?? [];
  const result: LeadGenerationByBusinessUnit[] = [];

  for (const row of rows) {
    const bu: LeadGenerationByBusinessUnit = {
      name: toText(row.Name) ?? "Unknown",
      leadGenerationOpportunity: Math.round(
        toNumber(row.LeadGenerationOpportunity),
      ),
      leadsSet: Math.round(toNumber(row.LeadsSet)),
      leadConversionRate: round(toNumber(row.LeadConversionRate), 3),
      averageLeadSale: round(toNumber(row.AverageLeadSale), 2),
      replacementOpportunity: Math.round(
        toNumber(row.ReplacementOpportunity),
      ),
      replacementLeadsSet: Math.round(
        toNumber(row.ReplacementLeadsSet),
      ),
      replacementLeadConversionRate: round(
        toNumber(row.ReplacementLeadConversionRate),
        3,
      ),
      membershipSales: round(toNumber(row.MembershipSales), 2),
      adjustmentRevenue: round(toNumber(row.AdjustmentRevenue), 2),
      totalRevenue: round(toNumber(row.TotalRevenue), 2),
      nonJobRevenue: round(toNumber(row.NonJobRevenue), 2),
    };

    if (hasAnyLeadActivity(bu)) {
      result.push(bu);
    }
  }

  return result;
}

export function registerIntelligenceCampaignPerformanceTool(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registry.register({
    name: "intel_campaign_performance",
    domain: "intelligence",
    operation: "read",
    readinessDomains: ["marketing", "calls", "bookings"],
    reports: { required: ["175", "176"] },
    description:
      "Compare campaign-attributed call and booking volumes over the selected dates. Bookings per call is a ratio of independently attributed totals, not a call-to-booking funnel. Report 175 revenue is tenant-wide; per-campaign revenue and ROAS are unavailable. Use campaignId to narrow the campaign rows. Source failures appear in _warnings." +
      '\n\nExamples:\n- "Which marketing campaigns are working?" -> startDate="2026-01-01", endDate="2026-03-10"\n- "How many calls are we getting from Google Ads?" -> startDate="2026-01-01", endDate="2026-03-10", campaignId=<Google Ads ID>\n- "Which campaigns have the most calls and bookings?" -> startDate="2026-01-01", endDate="2026-03-10"',
    schema: campaignPerformanceSchema.shape,
    handler: async (params) => {
      try {
        const input = campaignPerformanceSchema.parse(params);
        if (input.campaignId !== undefined && !Number.isSafeInteger(input.campaignId)) {
          throw new Error("Unsafe numeric campaign ID; omit campaignId to list campaigns");
        }
        const { startIso, endIso } = toDateRange(input.startDate, input.endDate, registry.timezone);
        const warnings: string[] = [];

        const maxCampaigns = input.limit ?? 20;

        // Parallelize all data fetches — independent API calls
        // Report 175 for revenue (single POST vs paginating all invoices)
        const [fetchedCampaigns, calls, bookings, revenueReport, leadGenerationReport] =
          await Promise.all([
            fetchWithWarning(
              warnings,
              "Campaign data",
              () =>
                fetchAllPages<GenericRecord>(client, "/tenant/{tenant}/campaigns", {
                  ids: input.campaignId === undefined ? undefined : String(input.campaignId),
                  active: input.campaignId === undefined ? "Any" : undefined,
                }),
              [],
            ),
            fetchWithWarning(
              warnings,
              "Call data",
              () =>
                fetchAllPages<GenericRecord>(client, "/v3/tenant/{tenant}/calls", {
                  createdOnOrAfter: startIso,
                  createdBefore: endIso,
                  active: "Any",
                }),
              [],
            ),
            fetchWithWarning(
              warnings,
              "Booking data",
              () =>
                fetchAllPages<GenericRecord>(client, "/tenant/{tenant}/bookings", {
                  createdOnOrAfter: startIso,
                  createdBefore: endIso,
                }),
              [],
            ),
            fetchWithWarning(
              warnings,
              "Revenue report (Report 175)",
              () => executeReport(client, "175", [
                      { name: "From", value: input.startDate },
                      { name: "To", value: input.endDate },
                    ], registry.reportBindings),
              null,
            ),
            fetchWithWarning(
              warnings,
              "Lead generation report (Report 176)",
              () => executeReport(client, "176", [
                      { name: "From", value: input.startDate },
                      { name: "To", value: input.endDate },
                    ], registry.reportBindings),
              null,
            ),
          ]);

        const campaigns =
          fetchedCampaigns.length > 0
            ? fetchedCampaigns
            : input.campaignId === undefined
              ? []
              : [{ id: input.campaignId, name: `Campaign ${input.campaignId}` }];

        // Validate before attribution, including calls without a campaign.
        // A warning with an empty fallback would misreport the ratio as zero.
        const seen = new Set<string>();
        for (const call of calls) claimCallId(call, seen);
        const callsByCampaignId = countByCampaign(calls);
        const bookingsByCampaignId = countByCampaign(bookings);
        const leadGeneration = parseLeadGenerationReport(leadGenerationReport);

        const campaignRows: Array<{
          id: CampaignId;
          name: string;
          calls: number;
          bookings: number;
          bookingsPerCallRatio: number;
          revenue: null;
          revenuePerCall: null;
        }> = [];

        for (const campaign of campaigns) {
          const id = listId(firstValue(campaign, ["id", "campaignId"]));
          if (id === null) {
            continue;
          }

          const name = campaignName(campaign, id);

          const callCount = callsByCampaignId.get(id) ?? 0;
          const bookingCount = bookingsByCampaignId.get(id) ?? 0;

          campaignRows.push({
            id,
            name,
            calls: callCount,
            bookings: bookingCount,
            bookingsPerCallRatio: round(safeDivide(bookingCount, callCount), 3),
            revenue: null,
            revenuePerCall: null,
          });
        }

        campaignRows.sort((a, b) => b.calls + b.bookings - (a.calls + a.bookings));

        const totalAvailable = campaignRows.length;
        const limitedCampaignRows =
          campaignRows.length > maxCampaigns ? campaignRows.slice(0, maxCampaigns) : campaignRows;
        if (campaignRows.length > maxCampaigns) {
          warnings.push(
            `Limited to ${maxCampaigns} of ${totalAvailable} campaigns. Use 'limit' param to increase (max 50) or 'campaignId' for a specific campaign.`,
          );
        }

        warnings.push(PER_CAMPAIGN_REVENUE_WARNING);

        const totalsCalls = campaignRows.reduce((total, row) => total + row.calls, 0);
        const totalsBookings = campaignRows.reduce((total, row) => total + row.bookings, 0);
        const unattributedCalls = calls.length - totalsCalls;
        const unattributedBookings = bookings.length - totalsBookings;

        // Extract total revenue from Report 175 instead of paginating all invoices
        const totalsRevenue = sumReport175TotalRevenue(revenueReport);

        const result: Record<string, unknown> = {
          period: {
            start: input.startDate,
            end: input.endDate,
          },
          campaigns: limitedCampaignRows,
          totals: {
            calls: totalsCalls,
            bookings: totalsBookings,
            bookingsPerCallRatio: round(safeDivide(totalsBookings, totalsCalls), 3),
            unattributedCalls,
            unattributedBookings,
            tenantRevenueForPeriod: totalsRevenue,
          },
          metricDefinitions: {
            bookingsPerCallRatio: "Campaign-attributed bookings divided by campaign-attributed calls; booking attribution is independent and this is not a funnel conversion rate.",
            tenantRevenueForPeriod: "Total tenant revenue for the period from Report 175; it is not attributed to the listed campaigns.",
          },
          leadGeneration,
        };

        if (campaignRows.length > maxCampaigns) {
          result.totalsNote = "Totals include every campaign; the campaigns array is limited to the top N.";
        }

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
