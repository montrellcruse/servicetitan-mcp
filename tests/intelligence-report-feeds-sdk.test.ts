import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it, vi } from "vitest";

import type { ServiceTitanClient } from "../src/client.js";
import { createMcpServer, loadConfig } from "../src/server.js";

const period = { startDate: "2026-01-01", endDate: "2026-01-31" };
const fields = (...names: string[]) => names.map((name) => ({ name }));

type ReportPost = (
  path: string,
  body: unknown,
  query: { page: number },
) => Promise<unknown>;

async function withMcpReportFixture(
  toolName: string,
  post: ReportPost,
  run: (client: Client) => Promise<void>,
  reportBindings?: string,
  timeoutMs?: string,
): Promise<void> {
  const config = loadConfig({
    ST_CLIENT_ID: "fixture",
    ST_CLIENT_SECRET: "fixture",
    ST_APP_KEY: "fixture",
    ST_TENANT_ID: "123",
    ST_LOG_LEVEL: "error",
    ST_TIMEZONE: "UTC",
    ST_TOOL_PROFILE: "analytics",
    ST_TOOLS: toolName,
    ST_REPORT_BINDINGS: reportBindings,
    ST_TOOL_TIMEOUT_MS: timeoutMs,
  });
  const api = { post } as unknown as ServiceTitanClient;
  const { server } = await createMcpServer(config, { client: api });
  const client = new Client({ name: "report-fixture", version: "1" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    await run(client);
  } finally {
    await client.close();
    await server.close();
  }
}

describe("intelligence report feeds over MCP", () => {
  it("returns actionable pacing feedback over MCP instead of a zero fallback", async () => {
    const post = vi.fn(async () => ({
      fields: fields("EmployeeName", "Date", "RegularHours", "OvertimeHours", "DoubleOvertimeHours"),
      data: [["Ada", "2026-01-01", 7, 1, 0]], hasMore: true,
    }));
    vi.stubEnv("NODE_ENV", "production"); // Exercise real pacing with a synthetic adapter.
    try {
      await withMcpReportFixture("intel_labor_cost", post, async client => {
        const response = await client.callTool({ name: "intel_labor_cost", arguments: period });
        expect(response.isError).toBe(true);
        expect(response.structuredContent?.error).toMatchObject({ message: expect.stringMatching(/Report 166.*deadline.*ST_TOOL_TIMEOUT_MS/) });
        expect(response.structuredContent).not.toHaveProperty("totalHours");
        expect(post).toHaveBeenCalledTimes(1);
      }, undefined, "500");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("combines rearranged columns from both pages of a configured labor report", async () => {
    await withMcpReportFixture(
      "intel_labor_cost",
      async (path, _body, { page }) => {
        expect(path).toBe("/tenant/{tenant}/report-category/custom/reports/9166/data");
        if (page === 1) {
          return {
            fields: fields("EmployeeName", "Date", "RegularHours", "OvertimeHours", "DoubleOvertimeHours", "GrossPay"),
            data: [["Ada", "2026-01-01", 7, 1, 0, 160]],
            page: 1,
            hasMore: true,
            totalCount: null,
          };
        }
        expect(page).toBe(2);
        return {
          fields: fields("GrossPay", "DoubleOvertimeHours", "Date", "RegularHours", "EmployeeName", "OvertimeHours"),
          data: [[0, 1, "2026-01-02", 4, "Lin", 2]],
          page: 2,
          hasMore: false,
          totalCount: 2,
        };
      },
      async (client) => {
        const response = await client.callTool({ name: "intel_labor_cost", arguments: period });
        expect(response.isError).not.toBe(true);
        expect(response.structuredContent).toMatchObject({
          totalHours: 15,
          regularHours: 11,
          overtimeHours: 3,
          doubleOvertimeHours: 1,
          totalGrossPay: 160,
          avgHourlyRate: 10.67,
          costAvailability: { available: true },
          employees: [
            { name: "Ada", totalHours: 8, grossPay: 160 },
            { name: "Lin", totalHours: 7, grossPay: 0 },
          ],
        });
        expect(response.structuredContent).not.toHaveProperty("_warnings");
      },
      '{"166":{"category":"custom","reportId":9166}}',
    );
  });

  it.each([
    { form: "nonnumeric text", value: "unknown" },
    { form: "a numeric prefix with trailing text", value: "160.25oops" },
    { form: "a hexadecimal string", value: "0xA0" },
    { form: "a boolean", value: true },
    { form: "an object", value: { amount: 160.25 } },
    { form: "null", value: null },
  ])("marks labor cost unavailable when GrossPay is $form and recovers after correction", async ({ value }) => {
    let grossPay: unknown = value;
    await withMcpReportFixture(
      "intel_labor_cost",
      async (path, _body, { page }) => {
        expect(path).toBe("/tenant/{tenant}/report-category/custom/reports/9166/data");
        return {
          fields: fields("EmployeeName", "Date", "RegularHours", "OvertimeHours", "DoubleOvertimeHours", "GrossPay"),
          data: page === 1 ? [["Ada", "2026-01-01", 7, 1, 0, 160]] : [["Lin", "2026-01-02", 3, 1, 1, grossPay]],
          hasMore: page === 1,
          totalCount: 2,
        };
      },
      async (client) => {
        const request = { name: "intel_labor_cost", arguments: period };
        const partial = await client.callTool(request);
        expect(partial.isError).not.toBe(true);
        expect(partial.structuredContent).toMatchObject({
          totalHours: 13,
          regularHours: 10,
          overtimeHours: 2,
          doubleOvertimeHours: 1,
          totalGrossPay: null,
          avgHourlyRate: null,
          costAvailability: { available: false, reason: expect.stringContaining("GrossPay") },
          employees: [
            { name: "Ada", totalHours: 8, grossPay: null, avgHourlyRate: null },
            { name: "Lin", totalHours: 5, grossPay: null, avgHourlyRate: null },
          ],
          _warnings: [expect.stringMatching(/Report 166 page 2.*invalid value for GrossPay/)],
        });

        grossPay = " +1.6025e2 ";
        const complete = await client.callTool(request);
        expect(complete.isError).not.toBe(true);
        expect(complete.structuredContent).toMatchObject({
          totalHours: 13,
          totalGrossPay: 320.25,
          avgHourlyRate: 24.63,
          costAvailability: { available: true },
          employees: [
            { name: "Lin", totalHours: 5, grossPay: 160.25 },
            { name: "Ada", totalHours: 8, grossPay: 160 },
          ],
        });
        expect(complete.structuredContent).not.toHaveProperty("_warnings");
      },
      '{"166":{"category":"custom","reportId":9166}}',
    );
  });

  it.each([{ grossPay: false }, { grossPay: true }])(
    "preserves recorded hours when some labor rows have no hours (GrossPay exposed: $grossPay)",
    async ({ grossPay }) => {
      await withMcpReportFixture(
        "intel_labor_cost",
        async () => ({
          fields: fields("EmployeeName", "Date", "RegularHours", "OvertimeHours", "DoubleOvertimeHours",
            ...(grossPay ? ["GrossPay"] : [])),
          data: [
            ["Ada", "2026-01-01", 7, 1, 0, ...(grossPay ? [160] : [])],
            ["Lin", "2026-01-02", null, null, null, ...(grossPay ? [35] : [])],
          ],
          hasMore: false,
          totalCount: 2,
        }),
        async (client) => {
          const response = await client.callTool({ name: "intel_labor_cost", arguments: period });
          expect(response.isError).not.toBe(true);
          expect(response.structuredContent).toMatchObject({
            totalHours: 8,
            regularHours: 7,
            overtimeHours: 1,
            doubleOvertimeHours: 0,
            totalGrossPay: grossPay ? 195 : null,
            costAvailability: { available: grossPay },
            employees: [
              { name: "Ada", totalHours: 8, grossPay: grossPay ? 160 : null },
              ...(grossPay ? [{ name: "Lin", totalHours: 0, grossPay: 35 }] : []),
            ],
          });
          expect(response.structuredContent).not.toHaveProperty("_warnings");
        },
      );
    },
  );

  it.each([
    { field: "RegularHours", hours: ["unavailable", 1, 0] },
    { field: "OvertimeHours", hours: [7, "1.5 hours", 0] },
    { field: "DoubleOvertimeHours", hours: [7, 1, null] },
  ])("rejects a malformed required $field without caching the labor result", async ({ field, hours }) => {
    let sourceHours: unknown[] = hours;
    await withMcpReportFixture(
      "intel_labor_cost",
      async (_path, _body, { page }) => ({
        fields: fields("EmployeeName", "Date", "RegularHours", "OvertimeHours", "DoubleOvertimeHours", "GrossPay"),
        data: page === 1
          ? [["Ada", "2026-01-01", 7, 1, 0, 160]]
          : [["Lin", "2026-01-02", ...sourceHours, 160]],
        hasMore: page === 1,
      }),
      async (client) => {
        const request = { name: "intel_labor_cost", arguments: period };
        const partial = await client.callTool(request);
        expect(partial.structuredContent).toMatchObject({
          totalHours: 0,
          totalGrossPay: null,
          employees: [],
          _warnings: [expect.stringContaining(`Report 166 page 2 returned an invalid value for ${field}`)],
        });

        sourceHours = [" 7.0 ", "1e0", 0];
        const complete = await client.callTool(request);
        expect(complete.structuredContent).toMatchObject({
          totalHours: 16,
          totalGrossPay: 320,
          avgHourlyRate: 20,
        });
        expect(complete.structuredContent).not.toHaveProperty("_warnings");
      },
    );
  });

  it.each([
    { form: "an object", value: { id: 10 } },
    { form: "nonnumeric text", value: "unknown" },
    { form: "a numeric prefix with trailing text", value: "10oops" },
    { form: "a fractional number", value: 10.5 },
    { form: "an unsafe integer", value: "9007199254740992" },
  ])("discards an invalid technician feed when the ID is $form and keeps other scorecard metrics", async ({ value }) => {
    let technicianId: unknown = value;
    await withMcpReportFixture(
      "intel_technician_scorecard",
      async (path) => {
        switch (path) {
          case "/tenant/{tenant}/report-category/technician-dashboard/reports/168/data":
            return {
              fields: fields(
                "Name", "CompletedRevenue", "OpportunityJobAverage", "OpportunityConversionRate", "Opportunity",
                "ConvertedJobs", "CustomerSatisfaction", "TechnicianId", "AdjustmentRevenue", "CompletedRevenueWithAdjustments",
              ),
              data: [
                ["Ada", "120.50", null, 0.5, 2, 1, null, technicianId, 0, 120.5],
                ["Total", 120.5, null, 0.5, 2, 1, null, 0, 0, 120.5],
                ["Unassigned", 120.5, null, 0.5, 2, 1, null, "-1", 0, 120.5],
                ["Unidentified", 900, null, 0.5, 2, 1, null, null, 0, 900],
              ],
              hasMore: false,
            };
          case "/tenant/{tenant}/report-category/technician-dashboard/reports/169/data":
            return {
              fields: fields(
                "Name", "ReplacementOpportunity", "LeadsSet", "AverageLeadSale", "ReplacementLeadConversionRate",
                "ReplacementLeadsSold", "TotalLeadSales", "AverageReplacementLeadSale", "TechnicianId",
              ),
              data: [],
              hasMore: false,
            };
          case "/tenant/{tenant}/report-category/technician-dashboard/reports/170/data":
            return {
              fields: fields(
                "Name", "RevenuePerHour", "BillableEfficiency", "Upsold", "TasksPerOpportunity",
                "OptionsPerOpportunity", "RecallsCaused", "TechnicianId", "AdjustmentRevenue", "CompletedRevenueWithAdjustments",
              ),
              data: [["Ada", 60, 0.5, 0, 0, 0, 0, 10, 0, 0]],
              hasMore: false,
            };
          default:
            throw new Error(`Unexpected fixture request ${path}`);
        }
      },
      async (client) => {
        const request = { name: "intel_technician_scorecard", arguments: period };
        const partial = await client.callTool(request);
        expect(partial.isError).not.toBe(true);
        expect(partial.structuredContent).toMatchObject({
          technicians: [{ id: 10, revenue: 0, revenuePerHour: 60 }],
          _warnings: [expect.stringMatching(/Report 168.*invalid value for TechnicianId/)],
        });

        technicianId = "10";
        const complete = await client.callTool(request);
        expect(complete.isError).not.toBe(true);
        expect(complete.structuredContent).toMatchObject({
          technicians: [{ id: 10, revenue: 120.5, revenuePerHour: 60, customerSatisfaction: 0 }],
        });
        expect(complete.structuredContent).not.toHaveProperty("_warnings");
      },
    );
  });

  it.each([
    { badReport: "2281", amount: "100 pending", sentCount: 0, notSentCount: 1 },
    { badReport: "2282", amount: "unavailable", sentCount: 1, notSentCount: 0 },
  ])("preserves the other invoice feed and retries invalid report $badReport", async ({
    badReport, amount, sentCount, notSentCount,
  }) => {
    let corrected = false;
    await withMcpReportFixture(
      "intel_invoice_tracking",
      async (path) => {
        const sent = path.endsWith("/2281/data");
        const key = sent ? "2281" : "2282";
        expect(path).toBe(`/tenant/{tenant}/report-category/operations/reports/${key}/data`);
        const names = [
          "InvoiceNumber", "Customer", "EMail", "Amount", "InvoiceBalance", "CustomerBalance",
          "Project", "ProjectEmailed", "JobNumber", "JobType", "BusinessUnit", "Technician", "InvoicedOn",
        ];
        const row = [
          sent ? "INV-1" : "INV-2", "Fixture Customer", null,
          key === badReport && !corrected ? amount : sent ? 100 : "250.50",
          0, 0, null, false, "JOB-1", "Fixture", "HVAC", "Ada", "2026-01-01",
        ];
        if (sent) {
          names.push("EmailedOn");
          row.push("2026-01-02");
        }
        return { fields: fields(...names), data: [row], hasMore: false };
      },
      async (client) => {
        const request = { name: "intel_invoice_tracking", arguments: period };
        const partial = await client.callTool(request);
        expect(partial.structuredContent).toMatchObject({
          sentCount,
          notSentCount,
          totalAmountSent: sentCount * 100,
          totalAmountNotSent: notSentCount * 250.5,
          highlights: [expect.stringContaining("unavailable")],
          _warnings: [expect.stringContaining(`Report ${badReport} page 1 returned an invalid value for Amount`)],
        });

        corrected = true;
        const complete = await client.callTool(request);
        expect(complete.structuredContent).toMatchObject({
          sentCount: 1,
          notSentCount: 1,
          totalAmountSent: 100,
          totalAmountNotSent: 250.5,
          sendRate: 50,
        });
        expect(complete.structuredContent).not.toHaveProperty("_warnings");
      },
    );
  });

  it("withholds the unit list when no report is available and preserves nulls on the wire", async () => {
    await withMcpReportFixture("intel_revenue_summary", async () => {
      throw new Error("Synthetic outage");
    }, async client => {
      const response = await client.callTool({ name: "intel_revenue_summary", arguments: period });
      expect(response.isError).not.toBe(true);
      expect(response.structuredContent).toMatchObject({
        byBusinessUnit: null, totalRevenue: null, sales: { totalSales: null },
        productivity: { averageRevenuePerHour: null },
        sourceAvailability: { revenue: "unavailable", sales: "unavailable", productivity: "notRequested", payments: "notRequested" },
      });
      expect(response.structuredContent?._warnings).toHaveLength(2);
      expect(response.content).toEqual([{ type: "text", text: expect.any(String) }]);
      expect(JSON.parse(response.content[0].text)).toEqual(response.structuredContent);
    });
  });

  const revenuePage = {
    fields: fields(
      "Name", "CompletedRevenue", "OpportunityJobAverage", "OpportunityConversionRate",
      "Opportunity", "ConvertedJobs", "CustomerSatisfaction", "AdjustmentRevenue",
      "TotalRevenue", "NonJobRevenue",
    ),
    data: [["Plumbing", 50, 50, 1, 1, 1, 0, 0, 60, 10]],
    hasMore: false,
  };

  it.each([
    {
      failure: "a non-array row",
      badPage: () => ({ ...revenuePage, data: [{ Name: "Plumbing" }] }),
      reason: /page 2.*invalid row/,
    },
    {
      failure: "an invalid revenue cell",
      badPage: () => ({ ...revenuePage, data: [["Plumbing", "invalid", 50, 1, 1, 1, 0, 0, 60, 10]] }),
      reason: /page 2.*invalid value for CompletedRevenue/,
    },
    {
      failure: "invalid field metadata",
      badPage: () => ({ ...revenuePage, fields: [...revenuePage.fields, { label: "Missing name" }] }),
      reason: /page 2.*invalid field/,
    },
    {
      failure: "a changed field set",
      badPage: () => ({ ...revenuePage, fields: [...revenuePage.fields.slice(0, -1), { name: "OtherRevenue" }] }),
      reason: /fields changed between pages/,
    },
    {
      failure: "a duplicate field",
      badPage: () => ({ ...revenuePage, fields: [...revenuePage.fields, { name: "Name" }] }),
      reason: /page 2.*duplicate field/,
    },
    {
      failure: "a failed later request",
      badPage: () => { throw new Error("Synthetic report outage"); },
      reason: /page 2 failed/,
    },
    {
      failure: "an empty continuation page",
      badPage: () => ({ ...revenuePage, data: [] }),
      reason: /page 2.*no rows/,
    },
    {
      failure: "an incorrect reported page size",
      badPage: () => ({ ...revenuePage, pageSize: 500 }),
      reason: /page 2.*pageSize/,
    },
    {
      failure: "a total first declared on the final page that exceeds the row count",
      badPage: () => ({ ...revenuePage, totalCount: 3 }),
      reason: /returned 2 rows but totalCount was 3/,
    },
    {
      failure: "conflicting totals on different pages",
      firstPageTotal: 2,
      badPage: () => ({ ...revenuePage, totalCount: 3 }),
      reason: /changed totalCount from 2 to 3/,
    },
  ])("preserves sales and retries a revenue feed after $failure", async ({ badPage, reason, firstPageTotal }) => {
    let firstAttempt = true;
    await withMcpReportFixture(
      "intel_revenue_summary",
      async (path, _body, { page }) => {
        if (path === "/tenant/{tenant}/report-category/business-unit-dashboard/reports/179/data") {
          return {
            fields: fields(
              "Name", "TotalSales", "ClosedAverageSale", "CloseRate", "SalesOpportunity",
              "OptionsPerOpportunity", "AdjustmentRevenue", "TotalRevenue", "NonJobRevenue",
            ),
            data: [["HVAC", 300, 150, 0.5, 4, 2, 0, 300, 0]],
            hasMore: false,
          };
        }

        expect(path).toBe("/tenant/{tenant}/report-category/business-unit-dashboard/reports/175/data");
        if (page === 1) {
          return {
            fields: revenuePage.fields,
            data: [["HVAC", 100, 100, 0.5, 2, 1, 0, 0, 120, 20]],
            hasMore: true,
            ...(firstPageTotal === undefined ? {} : { totalCount: firstPageTotal }),
          };
        }

        expect(page).toBe(2);
        if (firstAttempt) {
          firstAttempt = false;
          return badPage();
        }
        return revenuePage;
      },
      async (client) => {
        const request = { name: "intel_revenue_summary", arguments: period };
        const partial = await client.callTool(request);
        expect(partial.isError).not.toBe(true);
        expect(partial.structuredContent).toMatchObject({
          sourceAvailability: { revenue: "unavailable", sales: "available", productivity: "notRequested", payments: "notRequested" },
          totalRevenue: null,
          revenueBreakdown: { completedRevenue: null, nonJobRevenue: null, adjustmentRevenue: null },
          totalOpportunities: null, totalConvertedJobs: null, avgTicket: null, overallConversionRate: null,
          byBusinessUnit: [{
            name: "HVAC", totalRevenue: null, completedRevenue: null, nonJobRevenue: null, adjustmentRevenue: null,
            opportunities: null, convertedJobs: null, conversionRate: null, sales: { totalSales: 300 },
          }],
          sales: { totalSales: 300 },
          _warnings: [expect.stringContaining("Revenue report (Report 175) unavailable:")],
        });

        expect(partial.structuredContent?._warnings).toEqual([expect.stringMatching(reason)]);

        const complete = await client.callTool(request);
        expect(complete.isError).not.toBe(true);
        expect(complete.structuredContent).toMatchObject({
          sourceAvailability: { revenue: "available", sales: "available" },
          totalRevenue: 180,
          totalOpportunities: 3,
          totalConvertedJobs: 2,
          overallConversionRate: 66.7,
          sales: { totalSales: 300 },
        });
        expect(complete.structuredContent).not.toHaveProperty("_warnings");
      },
    );
  });
});
