import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ServiceTitanApiError, type ServiceTitanClient } from "../../src/client.js";
import type { ServiceTitanConfig } from "../../src/config.js";
import { loadIntelligenceDomain } from "../../src/domains/intelligence/index.js";
import {
  clearIntelCache,
  fetchAllPages,
  safeDivide,
  withIntelCache,
} from "../../src/domains/intelligence/helpers.js";
import { ToolRegistry } from "../../src/registry.js";
import { getReportContract } from "../../src/domains/intelligence/report-executor.js";
import { awaitWithSignal, withRequestContext } from "../../src/request-context.js";
import { ResultDelivery } from "../../src/result-delivery.js";
import type { ToolResponse } from "../../src/types.js";

const ORIGINAL_ST_RESPONSE_SHAPING = process.env.ST_RESPONSE_SHAPING;

interface TestContext {
  getMock: ReturnType<typeof vi.fn>;
  postMock: ReturnType<typeof vi.fn>;
  handlers: Map<string, (params: unknown) => Promise<ToolResponse>>;
  registry: ToolRegistry;
  server: { tool: ReturnType<typeof vi.fn> };
}

function createConfig(overrides: Partial<ServiceTitanConfig> = {}): ServiceTitanConfig {
  return {
    clientId: "client-id",
    clientSecret: "client-secret",
    appKey: "app-key",
    tenantId: "tenant-id",
    environment: "integration",
    readonlyMode: true,
    confirmWrites: false,
    maxResponseChars: 100000,
    enabledDomains: null,
    logLevel: "error",
    timezone: "UTC",
    allowedCallers: null,
    ...overrides,
  };
}

function createContext(overrides: Partial<ServiceTitanConfig> = {}): TestContext {
  const server = { registerTool: vi.fn() };
  const logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };

  const registry = new ToolRegistry(server as any, createConfig(overrides), logger as any);
  const postMock = vi.fn();
  const client = {
    get: vi.fn(),
    post: async (...args: unknown[]) => {
      const response = await postMock(args[0], args[1]);
      if (response && typeof response === "object" && Array.isArray(response.fields) && response.fields.length === 0) {
        const match = String(args[0]).match(/reports\/(\d+)\/data/);
        if (match) return { ...response, fields: getReportContract(match[1]).fields.map((name) => ({ name })) };
      }
      return response;
    },
  } as unknown as ServiceTitanClient;

  registry.attachClient(client);
  loadIntelligenceDomain(client, registry);

  const handlers = new Map<string, (params: unknown) => Promise<ToolResponse>>();
  for (const [name, _schema, handler] of server.registerTool.mock.calls) {
    handlers.set(name as string, handler as (params: unknown) => Promise<ToolResponse>);
  }

  return {
    getMock: (client as any).get,
    postMock,
    handlers,
    registry,
    server,
  };
}

function getHandler(
  handlers: Map<string, (params: unknown) => Promise<ToolResponse>>,
  toolName: string,
): (params: unknown) => Promise<ToolResponse> {
  const handler = handlers.get(toolName);
  if (!handler) {
    throw new Error(`Missing handler for ${toolName}`);
  }

  return handler;
}

function payloadFrom(result: ToolResponse): Record<string, any> {
  expect(result.isError).not.toBe(true);
  const text = result.content[0]?.text;
  expect(typeof text).toBe("string");
  return JSON.parse(text ?? "{}");
}

function expectAllNumbersFinite(value: unknown): void {
  if (typeof value === "number") {
    expect(Number.isFinite(value)).toBe(true);
    return;
  }

  if (Array.isArray(value)) {
    value.forEach((item) => expectAllNumbersFinite(item));
    return;
  }

  if (value && typeof value === "object") {
    Object.values(value).forEach((item) => expectAllNumbersFinite(item));
  }
}

function reportFields(...names: string[]): Array<{ name: string }> {
  return names.map((name) => ({ name }));
}

const PER_CAMPAIGN_REVENUE_WARNING =
  "Per-campaign revenue unavailable (ServiceTitan invoices API does not support campaign-level filtering). Total period revenue shown in totals only.";
const EMPTY_REPORT = { fields: [], data: [], hasMore: false };
const REPORT_175_FIELDS = reportFields(
  "Name",
  "CompletedRevenue",
  "OpportunityJobAverage",
  "OpportunityConversionRate",
  "Opportunity",
  "ConvertedJobs",
  "CustomerSatisfaction",
  "AdjustmentRevenue",
  "TotalRevenue",
  "NonJobRevenue",
);
const REPORT_176_FIELDS = reportFields(
  "Name",
  "LeadGenerationOpportunity",
  "LeadsSet",
  "LeadConversionRate",
  "AverageLeadSale",
  "ReplacementOpportunity",
  "ReplacementLeadsSet",
  "ReplacementLeadConversionRate",
  "MembershipSales",
  "AdjustmentRevenue",
  "TotalRevenue",
  "NonJobRevenue",
);
const REPORT_177_FIELDS = reportFields(
  "Name",
  "RevenuePerHour",
  "BillableEfficiency",
  "Upsold",
  "TasksPerOpportunity",
  "OptionsPerOpportunity",
  "RecallsCaused",
  "AdjustmentRevenue",
  "TotalRevenue",
  "NonJobRevenue",
);
const REPORT_179_FIELDS = reportFields(
  "Name",
  "TotalSales",
  "ClosedAverageSale",
  "CloseRate",
  "SalesOpportunity",
  "OptionsPerOpportunity",
  "AdjustmentRevenue",
  "TotalRevenue",
  "NonJobRevenue",
);
const ZERO_TECHNICIAN_LEAD_GENERATION = {
  replacementOpps: 0,
  leadsSet: 0,
  avgLeadSale: 0,
  conversionRate: 0,
  totalLeadSales: 0,
};
const ZERO_TECHNICIAN_MEMBERSHIPS = {
  opportunities: 0,
  sold: 0,
  conversionRate: 0,
};
const ZERO_TECHNICIAN_LEAD_SALES = {
  totalSales: 0,
  avgSale: 0,
  closeRate: 0,
};

describe("intelligence domain", () => {
  beforeEach(() => {
    process.env.ST_RESPONSE_SHAPING = "false";
    clearIntelCache();
  });

  afterEach(() => {
    if (ORIGINAL_ST_RESPONSE_SHAPING === undefined) {
      delete process.env.ST_RESPONSE_SHAPING;
      return;
    }

    process.env.ST_RESPONSE_SHAPING = ORIGINAL_ST_RESPONSE_SHAPING;
  });

  it("registers all 9 intelligence tools as read operations", () => {
    const { server, registry } = createContext();

    expect(server.registerTool).toHaveBeenCalledTimes(10);

    const names = new Set(
      server.registerTool.mock.calls.map((call) => call[0] as string),
    );

    expect(names).toEqual(
      new Set([
        "intel_lookup",
        "intel_revenue_summary",
        "intel_technician_scorecard",
        "intel_membership_health",
        "intel_estimate_pipeline",
        "intel_campaign_performance",
        "intel_daily_snapshot",
        "intel_csr_performance",
        "intel_labor_cost",
        "intel_invoice_tracking",
      ]),
    );

    const registeredTools = registry.getRegisteredTools();
    for (const tool of registeredTools) {
      expect(tool.domain).toBe("intelligence");
      expect(tool.operation).toBe("read");
    }
  });

  it("fetchAllPages paginates through all pages", async () => {
    const mockClient = {
      get: vi.fn(async (_path: string, params?: Record<string, unknown>) => {
        const page = Number(params?.page ?? 1);
        if (page === 1) {
          return { data: [{ id: 1 }], hasMore: true, page: 1 };
        }

        if (page === 2) {
          return { data: [{ id: 2 }], hasMore: true, page: 2 };
        }

        return { data: [{ id: 3 }], hasMore: false, page: 3 };
      }),
    } as unknown as ServiceTitanClient;

    const rows = await fetchAllPages<{ id: number }>(
      mockClient,
      "/tenant/{tenant}/invoices",
      {
        someFilter: "value",
      },
    );

    expect(rows).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect((mockClient as any).get).toHaveBeenCalledTimes(3);
    expect((mockClient as any).get).toHaveBeenNthCalledWith(
      1,
      "/tenant/{tenant}/invoices",
      expect.objectContaining({ page: 1, pageSize: 500, includeTotal: true }),
    );
    expect((mockClient as any).get).toHaveBeenNthCalledWith(
      2,
      "/tenant/{tenant}/invoices",
      expect.objectContaining({ page: 2, pageSize: 500, includeTotal: true }),
    );
  });

  it("fetchAllPages rejects malformed and contradictory pagination responses", async () => {
    const malformed={get:vi.fn(async()=>({items:[{id:1}],hasMore:false}))} as unknown as ServiceTitanClient;
    await expect(fetchAllPages(malformed,"/tenant/{tenant}/invoices",{})).rejects.toThrow(/Malformed paginated response/);
    const emptyMore={get:vi.fn(async()=>({data:[],hasMore:true}))} as unknown as ServiceTitanClient;
    await expect(fetchAllPages(emptyMore,"/tenant/{tenant}/invoices",{})).rejects.toThrow(/empty page with hasMore=true/);
    const arrayClient={get:vi.fn(async()=>[{id:1}])} as unknown as ServiceTitanClient;
    await expect(fetchAllPages(arrayClient,"/tenant/{tenant}/invoices",{})).resolves.toEqual([{id:1}]);
  });

  it("safeDivide handles finite and zero-denominator edge cases", () => {
    expect(safeDivide(10, 2)).toBe(5);
    expect(safeDivide(10, 0)).toBe(0);
    expect(safeDivide(10, Number.NaN)).toBe(0);
    expect(safeDivide(10, Number.POSITIVE_INFINITY)).toBe(0);
    expect(safeDivide(10, 0, 7)).toBe(7);
  });

  it("withIntelCache honors ttl overrides", async () => {
    vi.useFakeTimers();
    let calls = 0;

    const load = async () => {
      calls += 1;
      return { calls };
    };

    expect(await withIntelCache("intel_test", { id: 1 }, load, 1_000)).toEqual({ calls: 1 });
    expect(await withIntelCache("intel_test", { id: 1 }, load, 1_000)).toEqual({ calls: 1 });

    vi.advanceTimersByTime(1_001);

    expect(await withIntelCache("intel_test", { id: 1 }, load, 1_000)).toEqual({ calls: 2 });
  });

  it("withIntelCache never stores warning-bearing partial results", async () => {
    let calls = 0;
    const load = async () => {
      calls += 1;
      return {
        content: [{ type: "text", text: JSON.stringify({ _warnings: ["page unavailable"] }) }],
        structuredContent: { _warnings: ["page unavailable"] },
      };
    };
    await withIntelCache("intel_partial", { nested: { date: "2026-01-01" } }, load, 60_000);
    await withIntelCache("intel_partial", { nested: { date: "2026-01-01" } }, load, 60_000);
    expect(calls).toBe(2);
  });

  it("shares matching work and completed values only within a client", async () => {
    const first = {} as ServiceTitanClient;
    const second = {} as ServiceTitanClient;
    let calls = 0;
    const load = vi.fn(async () => ++calls);
    const query = (client: ServiceTitanClient, args: unknown) => withIntelCache("intel_clients", args, load, 1000, client);
    const a = { from: "2026-01-01", ids: [1, 2] };
    const b = { ids: [1, 2], from: "2026-01-01" };
    expect(await Promise.all([query(first, a), query(first, b), query(second, a)])).toEqual([1, 1, 2]);
    expect(await query(first, a)).toBe(1);
    expect(await query(second, b)).toBe(2);
    expect(await query(first, { ...a, ids: [2, 1] })).toBe(3);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("never caches or shares session-owned large-result handles", async () => {
    let calls=0;
    const load=async()=>({content:[{type:"text",text:JSON.stringify({retrievalTool:"st_result_read",resultId:`id-${++calls}`})}],structuredContent:{retrievalTool:"st_result_read",resultId:`id-${calls}`}});
    const resultDelivery = new ResultDelivery();
    await withRequestContext({resultDelivery},()=>withIntelCache("intel_handle",{},load,60_000));
    await withRequestContext({resultDelivery},()=>withIntelCache("intel_handle",{},load,60_000));
    expect(calls).toBe(2);
  });

  it("isolates cached shaped responses by request context and bounds cache entries", async () => {
    let calls = 0;
    const load = async () => ({ calls: ++calls });
    await withRequestContext({timezone:"UTC",maxResponseChars:1_000},()=>withIntelCache("intel_context",{},load,60_000));
    await withRequestContext({timezone:"America/Phoenix",maxResponseChars:1_000},()=>withIntelCache("intel_context",{},load,60_000));
    await withRequestContext({timezone:"UTC",maxResponseChars:2_000},()=>withIntelCache("intel_context",{},load,60_000));
    expect(calls).toBe(3);

    clearIntelCache();calls=0;
    for(let id=0;id<257;id+=1)await withIntelCache("intel_bound",{id},load,60_000);
    await withIntelCache("intel_bound",{id:0},load,60_000);
    expect(calls).toBe(258);
  });

  it("does not share an abortable in-flight load between request contexts", async () => {
    const firstController=new AbortController(),secondController=new AbortController();
    let resolve!:()=>void;const source=new Promise<void>(done=>{resolve=done;});let calls=0;
    const first=withRequestContext({signal:firstController.signal},()=>withIntelCache("intel_abort",{},async()=>{calls+=1;await awaitWithSignal(source,firstController.signal);return {ok:true};}));
    const second=withRequestContext({signal:secondController.signal},()=>withIntelCache("intel_abort",{},async()=>{calls+=1;await awaitWithSignal(source,secondController.signal);return {ok:true};}));
    firstController.abort();resolve();
    await expect(first).rejects.toMatchObject({name:"AbortError"});
    await expect(second).resolves.toEqual({ok:true});
    expect(calls).toBe(2);
    expect(secondController.signal.aborted).toBe(false);
  });

  it("intel_revenue_summary uses Report 175 for revenue and payments for collections", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_revenue_summary");

    postMock.mockImplementation(async (path: string) => {
      if (path === "/tenant/{tenant}/report-category/business-unit-dashboard/reports/175/data") {
        // Report 175 field order:
        // [Name, CompletedRevenue, OpportunityJobAvg, ConversionRate, Opportunity, ConvertedJobs,
        //  CustomerSatisfaction, AdjustmentRevenue, TotalRevenue, NonJobRevenue]
        return {
          fields: REPORT_175_FIELDS,
          data: [
            ["HVAC - Install", 400, 200, 1.0, 5, 5, 0, 0, 450, 50],
            ["HVAC - Service", 100, 100, 0.5, 10, 5, 0, 0, 150, 50],
            ["Admin", 0, 0, 0, 0, 0, 0, 0, 0, 0],
          ],
          hasMore: false,
        };
      }

      if (path === "/tenant/{tenant}/report-category/business-unit-dashboard/reports/177/data") {
        return {
          fields: REPORT_177_FIELDS,
          data: [
            ["HVAC - Install", 100, 0.8, 300, 2, 1.5, 1, 0, 450, 50],
            ["HVAC - Service", 80, 0.7, 100, 1.5, 1, 0, 0, 150, 50],
            ["Admin", 0, 0, 0, 0, 0, 0, 0, 0, 0],
          ],
          hasMore: false,
        };
      }

      if (path === "/tenant/{tenant}/report-category/business-unit-dashboard/reports/179/data") {
        return {
          fields: REPORT_179_FIELDS,
          data: [
            ["HVAC - Install", 1000, 500, 0.5, 4, 1.2, 0, 450, 50],
            ["HVAC - Service", 300, 300, 1.0, 1, 1, 0, 150, 50],
            ["Admin", 0, 0, 0, 0, 0, 0, 0, 0],
          ],
          hasMore: false,
        };
      }

      throw new Error(`Unexpected path: ${path}`);
    });

    getMock.mockImplementation(async (path: string, params?: Record<string, unknown>) => {
      if (path === "/tenant/{tenant}/payments") {
        if (Number(params?.page ?? 1) > 1) {
          return { data: [], hasMore: false, page: Number(params?.page) };
        }
        return {
          data: [
            { id: 1, amount: 250 },
            { id: 2, amount: 100 },
          ],
          hasMore: false,
          page: 1,
        };
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    const result = await handler({
      startDate: "2026-01-01",
      endDate: "2026-01-31",
      businessUnitId: 7,
      includeCollections: true,
      includeProductivityMetrics: true,
    });
    const payload = payloadFrom(result);

    expect(payload.totalRevenue).toBe(600);
    expect(payload.revenueBreakdown).toEqual({
      completedRevenue: 500,
      nonJobRevenue: 100,
      adjustmentRevenue: 0,
    });
    expect(payload.paymentsReceivedInPeriod).toBe(350);
    expect(payload.avgTicket).toBe(50);
    expect(payload.totalConvertedJobs).toBe(10);
    expect(payload.totalOpportunities).toBe(15);
    expect(payload.overallConversionRate).toBe(66.7);
    expect(payload.productivity).toEqual({
      averageRevenuePerHour: 90,
      averageBillableEfficiency: 0.75,
      totalUpsold: 400,
      averageTasksPerOpportunity: 1.75,
      averageOptionsPerOpportunity: 1.25,
      totalRecallsCaused: 1,
    });
    expect(payload.sales).toEqual({
      totalSales: 1300,
      averageClosedAvgSale: 400,
      averageCloseRate: 75,
      totalSalesOpportunity: 5,
      averageOptionsPerOpportunity: 1.1,
    });

    // Verify BU breakdown (zero-revenue "Admin" should be filtered out)
    expect(payload.byBusinessUnit).toEqual([
      expect.objectContaining({
        name: "HVAC - Install",
        productivity: {
          revenuePerHour: 100,
          billableEfficiency: 0.8,
          upsold: 300,
          tasksPerOpportunity: 2,
          optionsPerOpportunity: 1.5,
          recallsCaused: 1,
        },
        sales: {
          totalSales: 1000,
          closedAvgSale: 500,
          closeRate: 50,
          salesOpportunity: 4,
          optionsPerOpportunity: 1.2,
        },
      }),
      expect.objectContaining({
        name: "HVAC - Service",
        productivity: {
          revenuePerHour: 80,
          billableEfficiency: 0.7,
          upsold: 100,
          tasksPerOpportunity: 1.5,
          optionsPerOpportunity: 1,
          recallsCaused: 0,
        },
        sales: {
          totalSales: 300,
          closedAvgSale: 300,
          closeRate: 100,
          salesOpportunity: 1,
          optionsPerOpportunity: 1,
        },
      }),
    ]);

    // Verify Report 175 was called with correct parameters
    expect(postMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/report-category/business-unit-dashboard/reports/175/data",
      {
        parameters: [
          { name: "From", value: "2026-01-01" },
          { name: "To", value: "2026-01-31" },
          { name: "BusinessUnitIds", value: "7" },
        ],
      },
    );
    expect(postMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/report-category/business-unit-dashboard/reports/177/data",
      {
        parameters: [
          { name: "From", value: "2026-01-01" },
          { name: "To", value: "2026-01-31" },
          { name: "BusinessUnitIds", value: "7" },
        ],
      },
    );
    expect(postMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/report-category/business-unit-dashboard/reports/179/data",
      {
        parameters: [
          { name: "From", value: "2026-01-01" },
          { name: "To", value: "2026-01-31" },
          { name: "BusinessUnitIds", value: "7" },
        ],
      },
    );
  });

  it("intel_revenue_summary returns partial results with warnings on report failure", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_revenue_summary");

    postMock.mockImplementation(async (path: string) => {
      if (path === "/tenant/{tenant}/report-category/business-unit-dashboard/reports/175/data") {
        throw new Error("report outage");
      }

      if (
        path === "/tenant/{tenant}/report-category/business-unit-dashboard/reports/177/data" ||
        path === "/tenant/{tenant}/report-category/business-unit-dashboard/reports/179/data"
      ) {
        return EMPTY_REPORT;
      }

      throw new Error(`Unexpected path: ${path}`);
    });

    getMock.mockImplementation(async (path: string, params?: Record<string, unknown>) => {
      if (path === "/tenant/{tenant}/payments") {
        if (Number(params?.page ?? 1) > 1) {
          return { data: [], hasMore: false, page: Number(params?.page) };
        }
        return {
          data: [{ amount: 125 }],
          hasMore: false,
          page: 1,
        };
      }
      throw new Error(`Unexpected path: ${path}`);
    });

    const result = await handler({
      startDate: "2026-01-01",
      endDate: "2026-01-31",
      includeCollections: true,
      includeProductivityMetrics: true,
    });
    const payload = payloadFrom(result);

    expect(payload.totalRevenue).toBeNull();
    expect(payload.paymentsReceivedInPeriod).toBe(125);
    expect(payload.productivity).toEqual({
      averageRevenuePerHour: 0,
      averageBillableEfficiency: 0,
      totalUpsold: 0,
      averageTasksPerOpportunity: 0,
      averageOptionsPerOpportunity: 0,
      totalRecallsCaused: 0,
    });
    expect(payload.sales).toEqual({
      totalSales: 0,
      averageClosedAvgSale: 0,
      averageCloseRate: 0,
      totalSalesOpportunity: 0,
      averageOptionsPerOpportunity: 0,
    });
    expect(payload._warnings).toEqual([
      "Revenue report (Report 175) unavailable: Report 175 page 1 failed: report outage",
    ]);
  });

  it("keeps verified revenue when opt-ins and sales are denied, retrying only until complete", async () => {
    const { handlers, getMock, postMock } = createContext();
    const summary = getHandler(handlers, "intel_revenue_summary");
    const input = { startDate: "2026-01-01", endDate: "2026-01-31", includeCollections: true, includeProductivityMetrics: true };
    let denied = true;
    postMock.mockImplementation(async (path: string) => {
      if (path.endsWith("/175/data")) {
        return { ...EMPTY_REPORT, data: [["HVAC", 25, 25, 1, 1, 1, 0, 0, 30, 5]] };
      }
      if (denied) throw new ServiceTitanApiError(403, "Denied", path);
      return EMPTY_REPORT;
    });
    getMock.mockRejectedValueOnce(new ServiceTitanApiError(403, "Denied", "/payments"))
      .mockResolvedValue({ data: [{ amount: 12 }], hasMore: false });
    const partial = payloadFrom(await summary(input));
    expect(partial).toMatchObject({
      totalRevenue: 30, avgTicket: 25, paymentsReceivedInPeriod: null,
      byBusinessUnit: [{ name: "HVAC", totalRevenue: 30 }],
      sourceAvailability: { revenue: "available", sales: "unavailable", productivity: "unavailable", payments: "unavailable" },
    });
    expect(Object.values(partial.sales)).toEqual(Array(5).fill(null));
    expect(Object.values(partial.productivity)).toEqual(Array(6).fill(null));
    expect(partial._warnings).toHaveLength(3);
    denied = false;
    const recovered = payloadFrom(await summary(input));
    expect(recovered).toMatchObject({
      totalRevenue: 30, sales: { totalSales: 0 }, productivity: { totalUpsold: 0 }, paymentsReceivedInPeriod: 12,
      sourceAvailability: { sales: "available", productivity: "available", payments: "available" },
    });
    expect(recovered).not.toHaveProperty("_warnings");
    expect(payloadFrom(await summary(input))).toEqual(recovered);
    expect(getMock).toHaveBeenCalledTimes(2);
  });

  it("intel_revenue_summary handles empty datasets with zero values", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_revenue_summary");

    postMock.mockResolvedValue({ fields: [], data: [], hasMore: false });
    getMock.mockResolvedValue({ data: [], hasMore: false, page: 1 });

    const result = await handler({ startDate: "2026-01-01", endDate: "2026-01-31", includeCollections: true });
    const payload = payloadFrom(result);

    expect(payload.totalRevenue).toBe(0);
    expect(payload.paymentsReceivedInPeriod).toBe(0);
    expect(payload.avgTicket).toBe(0);
    expect(payload.overallConversionRate).toBe(0);
    expect(payload.byBusinessUnit).toEqual([]);
    expectAllNumbersFinite(payload);
  });

  it("intel_technician_scorecard computes per-tech and team metrics with date handling", async () => {
    const { handlers, postMock } = createContext();
    const handler = getHandler(handlers, "intel_technician_scorecard");

    postMock.mockImplementation(async (path: string) => {
      if (path === "/tenant/{tenant}/report-category/technician-dashboard/reports/168/data") {
        return {
          fields: [],
          data: [
            ["Mike Johnson", 1000, 250, 0.5, 4, 2, 4.8, 10, 0, 1000],
            ["Nina Lopez", 0, 0, 0, 0, 0, 0, 11, 0, 0],
            ["Install Leader", 0, 0, 0, 0, 0, 0, 12, 0, 0],
          ],
          hasMore: false,
        };
      }

      if (path === "/tenant/{tenant}/report-category/technician-dashboard/reports/170/data") {
        return {
          fields: [],
          data: [
            ["Mike Johnson", 200, 0.85, 300, 0, 0, 1, 10, 0, 1000],
            ["Nina Lopez", 0, 0, 0, 0, 0, 0, 11, 0, 0],
            ["Install Leader", 0, 0, 0, 0, 0, 0, 12, 0, 0],
          ],
          hasMore: false,
        };
      }

      if (path === "/tenant/{tenant}/report-category/technician-dashboard/reports/169/data") {
        return {
          fields: [],
          data: [
            ["Mike Johnson", 3, 2, 750, 0.5, 1, 1500, 750, 10],
            ["Nina Lopez", 0, 0, 0, 0, 0, 0, 0, 11],
            ["Install Leader", 0, 0, 0, 0, 0, 0, 0, 12],
          ],
          hasMore: false,
        };
      }

      if (path === "/tenant/{tenant}/report-category/technician-dashboard/reports/171/data") {
        return {
          fields: [],
          data: [
            ["Mike Johnson", 4, 1, 0.25, 10, 0, 0],
            ["Nina Lopez", 0, 0, 0, 11, 0, 0],
            ["Install Leader", 0, 0, 0, 12, 0, 0],
          ],
          hasMore: false,
        };
      }

      if (path === "/tenant/{tenant}/report-category/technician-dashboard/reports/173/data") {
        return {
          fields: [],
          data: [
            ["Mike Johnson", "HVAC Service", 500, 250, 0.4, 1.5, 3, "Service", 8, 0, 0, 10],
            ["Nina Lopez", "HVAC Service", 0, 0, 0, 0, 3, "Service", 8, 0, 0, 11],
            ["Install Leader", "Install", 0, 0, 0, 0, 4, "Install", 8, 0, 0, 12],
          ],
          hasMore: false,
        };
      }

      if (path === "/tenant/{tenant}/report-category/technician-dashboard/reports/174/data") {
        return {
          fields: [],
          data: [
            ["Mike Johnson", 300, 300, 0.6, 1.2, 10, 0, 0],
            ["Nina Lopez", 0, 0, 0, 0, 11, 0, 0],
            ["Install Leader", 0, 0, 0, 0, 12, 0, 0],
          ],
          hasMore: false,
        };
      }

      if (path === "/tenant/{tenant}/report-category/operations/reports/165/data") {
        return {
          fields: [],
          data: [
            ["INV-1", "HVAC Service", "Mike Johnson, Kevin Herrera"],
            ["INV-2", "HVAC Service", "Mike Johnson"],
            ["INV-3", "HVAC Service", "Kevin Herrera"],
            ["INV-4", "HVAC Service", "Install Leader"],
            ["INV-5", "HVAC Service", "Install Leader"],
          ],
          hasMore: false,
        };
      }

      throw new Error(`Unexpected path: ${path}`);
    });

    const result = await handler({
      startDate: "2026-01-01",
      endDate: "2026-01-10",
      businessUnitId: 3,
      includeExtendedMetrics: true,
    });
    const payload = payloadFrom(result);

    // Tech 12 "Install Leader" only had data in Report 165 (now removed).
    // All their metrics in 168/169/170/171/173/174 are zero, so they are filtered out.
    expect(payload.technicians).toEqual([
      {
        id: 10,
        name: "Mike Johnson",
        jobsCompleted: null,
        revenue: 1000,
        averageTicket: 250,
        opportunities: 4,
        convertedJobs: 2,
        conversionRate: 50,
        customerSatisfaction: 4.8,
        revenuePerHour: 200,
        billableEfficiency: 0.85,
        recallsCaused: 1,
        upsold: 300,
        jobsPerDay: null,
        convertedJobsPerWeekday: 0.29,
        leadGeneration: {
          replacementOpps: 3,
          leadsSet: 2,
          avgLeadSale: 750,
          conversionRate: 50,
          totalLeadSales: 1500,
        },
        memberships: {
          opportunities: 4,
          sold: 1,
          conversionRate: 25,
        },
        salesFromTechLeads: {
          totalSales: 500,
          avgSale: 250,
          closeRate: 40,
        },
        salesFromMarketingLeads: {
          totalSales: 300,
          avgSale: 300,
          closeRate: 60,
        },
      },
    ]);

    // teamAverages now computed over 1 technician (Mike Johnson only)
    expect(payload.teamAverages).toEqual({
      jobsCompleted: null,
      revenue: 1000,
      averageTicket: 250,
      opportunities: 4,
      convertedJobs: 2,
      conversionRate: 50,
      customerSatisfaction: 4.8,
      revenuePerHour: 200,
      billableEfficiency: 0.85,
      recallsCaused: 1,
      upsold: 300,
      jobsPerDay: null,
      convertedJobsPerWeekday: 0.29,
      leadGeneration: {
        replacementOpps: 3,
        leadsSet: 2,
        avgLeadSale: 750,
        conversionRate: 50,
        totalLeadSales: 1500,
      },
      memberships: {
        opportunities: 4,
        sold: 1,
        conversionRate: 25,
      },
      salesFromTechLeads: {
        totalSales: 500,
        avgSale: 250,
        closeRate: 40,
      },
      salesFromMarketingLeads: {
        totalSales: 300,
        avgSale: 300,
        closeRate: 60,
      },
    });

    expect(payload._warnings).toBeUndefined();

    expect(postMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/report-category/technician-dashboard/reports/168/data",
      {
        parameters: [
          { name: "From", value: "2026-01-01" },
          { name: "To", value: "2026-01-10" },
          { name: "BusinessUnitId", value: "3" },
        ],
      },
    );

    expect(postMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/report-category/technician-dashboard/reports/170/data",
      {
        parameters: [
          { name: "From", value: "2026-01-01" },
          { name: "To", value: "2026-01-10" },
          { name: "BusinessUnitId", value: "3" },
        ],
      },
    );

    expect(postMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/report-category/technician-dashboard/reports/169/data",
      {
        parameters: [
          { name: "From", value: "2026-01-01" },
          { name: "To", value: "2026-01-10" },
          { name: "BusinessUnitId", value: "3" },
        ],
      },
    );

    expect(postMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/report-category/technician-dashboard/reports/171/data",
      {
        parameters: [
          { name: "From", value: "2026-01-01" },
          { name: "To", value: "2026-01-10" },
          { name: "BusinessUnitId", value: "3" },
        ],
      },
    );

    expect(postMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/report-category/technician-dashboard/reports/173/data",
      {
        parameters: [
          { name: "From", value: "2026-01-01" },
          { name: "To", value: "2026-01-10" },
          { name: "BusinessUnitId", value: "3" },
        ],
      },
    );

    expect(postMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/report-category/technician-dashboard/reports/174/data",
      {
        parameters: [
          { name: "From", value: "2026-01-01" },
          { name: "To", value: "2026-01-10" },
          { name: "BusinessUnitId", value: "3" },
        ],
      },
    );

    // Report 165 is no longer called (jobsCompleted now uses ConvertedJobs from Report 168)
  });

  it.each([
    { startDate: "2026-01-05", endDate: "2026-01-09", pace: 0.4, teamPace: 0.4 },
    { startDate: "2026-01-10", endDate: "2026-01-11", pace: null, teamPace: null },
  ])("ranks by revenue before limiting and reports conversion pace for $startDate through $endDate", async ({
    startDate, endDate, pace, teamPace,
  }) => {
    const { handlers, postMock } = createContext();
    postMock.mockImplementation(async (path: string) => path.endsWith("/168/data") ? {
      fields: reportFields(
        "Name", "CompletedRevenue", "OpportunityJobAverage", "OpportunityConversionRate", "Opportunity",
        "ConvertedJobs", "CustomerSatisfaction", "TechnicianId", "AdjustmentRevenue", "CompletedRevenueWithAdjustments",
      ),
      data: [
        ["Low", 100, 100, 1, 1, 1, 0, 12, 0, 100],
        ["High B", 900, 300, 1, 3, 3, 0, 11, 0, 900],
        ["High A", 900, 450, 1, 2, 2, 0, 10, 0, 900],
      ],
      hasMore: false,
    } : EMPTY_REPORT);

    const payload = payloadFrom(await getHandler(handlers, "intel_technician_scorecard")({
      startDate, endDate, limit: 2,
    }));

    expect(payload.technicians.map((tech: { id: number }) => tech.id)).toEqual([10, 11]);
    expect(payload.technicians[0]).toMatchObject({
      jobsCompleted: null, jobsPerDay: null, convertedJobs: 2, convertedJobsPerWeekday: pace,
    });
    expect(payload.teamAverages.revenue).toBe(633.33);
    expect(payload.teamAverages.convertedJobsPerWeekday).toBe(teamPace);
    expect(payload.rankedBy).toBe("revenue");
  });

  it("intel_technician_scorecard keeps partial data when one endpoint fails", async () => {
    const { handlers, postMock } = createContext();
    const handler = getHandler(handlers, "intel_technician_scorecard");

    postMock.mockImplementation(async (path: string) => {
      if (path === "/tenant/{tenant}/report-category/technician-dashboard/reports/168/data") {
        throw new Error("report outage");
      }

      if (path === "/tenant/{tenant}/report-category/technician-dashboard/reports/170/data") {
        return {
          fields: [],
          data: [["Mike Johnson", 150, 0.6, 80, 0, 0, 2, 10, 0, 0]],
          hasMore: false,
        };
      }

      if (path === "/tenant/{tenant}/report-category/technician-dashboard/reports/169/data") {
        return {
          fields: [],
          data: [["Mike Johnson", 2, 1, 200, 0.5, 1, 200, 200, 10]],
          hasMore: false,
        };
      }

      if (path === "/tenant/{tenant}/report-category/technician-dashboard/reports/171/data") {
        return {
          fields: [],
          data: [["Mike Johnson", 3, 1, 0.333, 10, 0, 0]],
          hasMore: false,
        };
      }

      if (path === "/tenant/{tenant}/report-category/technician-dashboard/reports/173/data") {
        return {
          fields: [],
          data: [["Mike Johnson", "HVAC Service", 400, 200, 0.5, 0, 0, 0, 0, 0, 0, 10]],
          hasMore: false,
        };
      }

      if (path === "/tenant/{tenant}/report-category/technician-dashboard/reports/174/data") {
        return {
          fields: [],
          data: [["Mike Johnson", 250, 250, 1, 0, 10, 0, 0]],
          hasMore: false,
        };
      }

      if (path === "/tenant/{tenant}/report-category/operations/reports/165/data") {
        return {
          fields: [],
          data: [["INV-101", "HVAC Service", "Mike Johnson"]],
          hasMore: false,
        };
      }

      throw new Error(`Unexpected path: ${path}`);
    });

    const result = await handler({ startDate: "2026-01-01", endDate: "2026-01-31", includeExtendedMetrics: true });
    const payload = payloadFrom(result);

    expect(payload.rankedBy).toBeNull();
    expect(payload.technicians[0]).toEqual({
      id: 10,
      name: "Mike Johnson",
      jobsCompleted: null,
      revenue: 0,
      averageTicket: 0,
      opportunities: 0,
      convertedJobs: 0,
      conversionRate: 0,
      customerSatisfaction: 0,
      revenuePerHour: 150,
      billableEfficiency: 0.6,
      recallsCaused: 2,
      upsold: 80,
      jobsPerDay: null,
      convertedJobsPerWeekday: null,
      leadGeneration: {
        replacementOpps: 2,
        leadsSet: 1,
        avgLeadSale: 200,
        conversionRate: 50,
        totalLeadSales: 200,
      },
      memberships: {
        opportunities: 3,
        sold: 1,
        conversionRate: 33.3,
      },
      salesFromTechLeads: {
        totalSales: 400,
        avgSale: 200,
        closeRate: 50,
      },
      salesFromMarketingLeads: {
        totalSales: 250,
        avgSale: 250,
        closeRate: 100,
      },
    });
    expect(payload._warnings).toEqual([
      "Technician revenue report (Report 168) unavailable: Report 168 page 1 failed: report outage",
    ]);
  });

  it("intel_technician_scorecard returns zeros for empty technician data", async () => {
    const { handlers, postMock } = createContext();
    const handler = getHandler(handlers, "intel_technician_scorecard");

    postMock.mockResolvedValue(EMPTY_REPORT);

    const result = await handler({ startDate: "2026-01-01", endDate: "2026-01-31" });
    const payload = payloadFrom(result);

    expect(payload.technicians).toEqual([]);
    expect(payload.teamAverages).toEqual({
      jobsCompleted: null,
      revenue: 0,
      averageTicket: 0,
      opportunities: 0,
      convertedJobs: 0,
      conversionRate: 0,
      customerSatisfaction: 0,
      revenuePerHour: 0,
      billableEfficiency: 0,
      recallsCaused: 0,
      upsold: 0,
      jobsPerDay: null,
      convertedJobsPerWeekday: 0,
      leadGeneration: ZERO_TECHNICIAN_LEAD_GENERATION,
      memberships: ZERO_TECHNICIAN_MEMBERSHIPS,
      salesFromTechLeads: ZERO_TECHNICIAN_LEAD_SALES,
      salesFromMarketingLeads: ZERO_TECHNICIAN_LEAD_SALES,
    });
    expectAllNumbersFinite(payload);
  });

  it("queries membership invoices by provider day even outside UTC", async () => {
    const { handlers, getMock, postMock } = createContext({ timezone: "America/Phoenix" });
    postMock.mockResolvedValue(EMPTY_REPORT);
    getMock.mockResolvedValue({ data: [{ total: "12.50" }], hasMore: false });
    const result = await getHandler(handlers, "intel_membership_health")({
      startDate: "2026-01-01", endDate: "2026-01-31", includeServiceRevenue: true,
    });
    expect(payloadFrom(result).totalServiceRevenue).toBe(12.5);
    expect(getMock).toHaveBeenCalledWith("/tenant/{tenant}/invoices", expect.objectContaining({
      invoicedOnOrAfter: "2026-01-01T00:00:00.000Z",
      invoicedOnBefore: "2026-01-31T23:59:59.999Z",
    }));
  });

  it("intel_membership_health computes retention and total revenue context", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_membership_health");

    postMock.mockImplementation(async (path: string) => {
      if (path === "/tenant/{tenant}/report-category/marketing/reports/182/data") {
        return {
          fields: [
            { name: "Name" },
            { name: "Suspended" },
            { name: "Canceled" },
            { name: "Expired" },
            { name: "Deleted" },
            { name: "Renewed" },
            { name: "Reactivated" },
            { name: "NewSales" },
            { name: "ActiveAtEnd" },
          ],
          data: [
            ["Gold Plan", 2, 1, 0, 0, 5, 1, 3, 20],
            ["Silver Plan", 1, 2, 1, 1, 4, 0, 1, 5],
            ["Legacy Plan", 0, 0, 0, 0, 0, 0, 0, 0],
          ],
          hasMore: false,
        };
      }

      if (path === "/tenant/{tenant}/report-category/business-unit-dashboard/reports/178/data") {
        return {
          fields: [],
          data: [
            ["HVAC", 8, 3, 0.375, 0, 0, 0],
            ["Plumbing", 2, 1, 0.5, 0, 0, 0],
            ["Admin", 0, 0, 0, 0, 0, 0],
          ],
          hasMore: false,
        };
      }

      throw new Error(`Unexpected path: ${path}`);
    });

    getMock.mockImplementation(async (path: string, params?: Record<string, unknown>) => {
      if (path === "/tenant/{tenant}/invoices") {
        if (Number(params?.page ?? 1) > 1) {
          return { data: [], hasMore: false, page: Number(params?.page) };
        }
        return {
          data: [
            { id: 1, total: 100 },
            { id: 2, total: 200 },
            { id: 3, total: 50 },
            { id: 4, total: 80 },
            { id: 5, total: 150 },
          ],
          hasMore: false,
          page: 1,
        };
      }

      throw new Error(`Unexpected path: ${path}`);
    });

    const result = await handler({ startDate: "2026-01-01", endDate: "2026-01-31", includeServiceRevenue: true });
    const payload = payloadFrom(result);

    expect(payload.activeMemberships).toBe(25);
    expect(payload.newSignups).toBe(4);
    expect(payload.cancellations).toBe(3);
    expect(payload.expirations).toBe(1);
    expect(payload.renewals).toBe(9);
    expect(payload.suspended).toBe(3);
    expect(payload.reactivated).toBe(1);
    expect(payload.deleted).toBe(1);
    expect(payload.activeToCancellationRatio).toBeCloseTo(0.893, 3);
    expect(payload.totalServiceRevenue).toBe(580);
    expect(payload.conversionTotals).toEqual({
      opportunities: 10,
      converted: 4,
      conversionRate: 40,
    });
    expect(payload.conversionByBusinessUnit).toEqual([
      { name: "HVAC", opportunities: 8, converted: 3, conversionRate: 37.5 },
      { name: "Plumbing", opportunities: 2, converted: 1, conversionRate: 50 },
    ]);
    expect(payload.membershipTypes).toEqual([
      {
        name: "Gold Plan",
        activeAtEnd: 20,
        newSales: 3,
        canceled: 1,
        expired: 0,
        renewed: 5,
        suspended: 2,
        reactivated: 1,
      },
      {
        name: "Silver Plan",
        activeAtEnd: 5,
        newSales: 1,
        canceled: 2,
        expired: 1,
        renewed: 4,
        suspended: 1,
        reactivated: 0,
      },
    ]);

    expect(postMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/report-category/marketing/reports/182/data",
      {
        parameters: [
          { name: "From", value: "2026-01-01" },
          { name: "To", value: "2026-01-31" },
        ],
      },
    );
    expect(postMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/report-category/business-unit-dashboard/reports/178/data",
      {
        parameters: [
          { name: "From", value: "2026-01-01" },
          { name: "To", value: "2026-01-31" },
        ],
      },
    );

    expect(getMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/invoices",
      expect.objectContaining({
        invoicedOnOrAfter: "2026-01-01T00:00:00.000Z",
        invoicedOnBefore: "2026-01-31T23:59:59.999Z",
      }),
    );
  });

  it("intel_membership_health supports partial failures with warnings", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_membership_health");

    postMock.mockImplementation(async (path: string) => {
      if (path === "/tenant/{tenant}/report-category/marketing/reports/182/data") {
        throw new Error("report outage");
      }

      if (path === "/tenant/{tenant}/report-category/business-unit-dashboard/reports/178/data") {
        return {
          fields: [],
          data: [["HVAC", 4, 2, 0.5, 0, 0, 0]],
          hasMore: false,
        };
      }

      throw new Error(`Unexpected path: ${path}`);
    });

    getMock.mockImplementation(async (path: string, params?: Record<string, unknown>) => {
      if (path === "/tenant/{tenant}/invoices") {
        if (Number(params?.page ?? 1) > 1) {
          return { data: [], hasMore: false, page: Number(params?.page) };
        }
        return {
          data: [
            { total: 50 },
            { total: 75 },
          ],
          hasMore: false,
          page: 1,
        };
      }

      throw new Error(`Unexpected path: ${path}`);
    });

    const result = await handler({ startDate: "2026-01-01", endDate: "2026-01-31", includeServiceRevenue: true });
    const payload = payloadFrom(result);

    expect(payload.activeMemberships).toBe(0);
    expect(payload.newSignups).toBe(0);
    expect(payload.cancellations).toBe(0);
    expect(payload.expirations).toBe(0);
    expect(payload.renewals).toBe(0);
    expect(payload.suspended).toBe(0);
    expect(payload.reactivated).toBe(0);
    expect(payload.deleted).toBe(0);
    expect(payload.totalServiceRevenue).toBe(125);
    expect(payload.conversionTotals).toEqual({
      opportunities: 4,
      converted: 2,
      conversionRate: 50,
    });
    expect(payload.conversionByBusinessUnit).toEqual([
      { name: "HVAC", opportunities: 4, converted: 2, conversionRate: 50 },
    ]);
    expect(payload.membershipTypes).toEqual([]);
    expect(payload._warnings).toEqual([
      "Membership summary report (Report 182) unavailable: Report 182 page 1 failed: report outage",
    ]);
  });

  it("intel_membership_health handles empty datasets", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_membership_health");

    postMock.mockResolvedValue({ fields: [], data: [], hasMore: false });
    getMock.mockResolvedValue({ data: [], hasMore: false, page: 1 });

    const result = await handler({ startDate: "2026-01-01", endDate: "2026-01-31", includeServiceRevenue: true });
    const payload = payloadFrom(result);

    expect(payload.activeMemberships).toBe(0);
    expect(payload.newSignups).toBe(0);
    expect(payload.cancellations).toBe(0);
    expect(payload.expirations).toBe(0);
    expect(payload.renewals).toBe(0);
    expect(payload.suspended).toBe(0);
    expect(payload.reactivated).toBe(0);
    expect(payload.deleted).toBe(0);
    expect(payload.activeToCancellationRatio).toBe(0);
    expect(payload.totalServiceRevenue).toBe(0);
    expect(payload.conversionTotals).toEqual({
      opportunities: 0,
      converted: 0,
      conversionRate: 0,
    });
    expect(payload.membershipTypes).toEqual([]);
    expectAllNumbersFinite(payload);
  });

  it("intel_estimate_pipeline computes funnel, age buckets, stale list, and date params", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_estimate_pipeline");

    getMock.mockImplementation(async (path: string, params?: Record<string, unknown>) => {
      if (path !== "/tenant/{tenant}/estimates") {
        throw new Error(`Unexpected path: ${path}`);
      }

      // fetchAllPagesBlind fires all pages simultaneously; only page 1 has data
      if (Number(params?.page ?? 1) > 1) {
        return { data: [], hasMore: false, page: Number(params?.page) };
      }

      return {
        data: [
          { id: 1, status: "Open", createdOn: "2026-01-30T08:00:00.000Z", total: 1000, customerName: "A" },
          { id: 2, status: "Open", createdOn: "2026-01-20T08:00:00.000Z", total: 2000, customerName: "B" },
          { id: 3, status: "Open", createdOn: "2026-01-01T08:00:00.000Z", total: 3000, customerName: "C" },
          { id: 4, status: "Open", createdOn: "2025-12-15T08:00:00.000Z", total: 4000, customerName: "D" },
          {
            id: 5,
            status: "Sold",
            createdOn: "2026-01-10T08:00:00.000Z",
            soldOn: "2026-01-15T08:00:00.000Z",
            total: 5000,
            customerName: "E",
          },
          {
            id: 6,
            status: "Sold",
            createdOn: "2026-01-05T08:00:00.000Z",
            soldOn: "2026-01-06T08:00:00.000Z",
            total: 1000,
            customerName: "F",
          },
          { id: 7, status: "Dismissed", createdOn: "2026-01-07T08:00:00.000Z", total: 800, customerName: "G" },
        ],
        hasMore: false,
        page: 1,
      };
    });

    postMock.mockResolvedValue({
      fields: [],
      data: [
        ["Jamie Tech", 2, 7500, 0.5, 6, 1.8, 77, 100, 15100],
        ["Pat Tech", 1, 4500, 0.25, 8, 1.2, 88, 0, 9000],
        // Zero-activity tech — should be filtered out
        ["Admin Ghost", 0, 0, 0, 0, 0, 99, 0, 0],
      ],
      hasMore: false,
    });

    const result = await handler({
      startDate: "2026-01-01",
      endDate: "2026-01-31",
      soldById: 77,
    });
    const payload = payloadFrom(result);

    expect(payload.totalEstimates).toBe(7);
    expect(payload.pipeline).toEqual({
      open: { count: 4, value: 10000 },
      sold: { count: 2, value: 6000 },
      dismissed: { count: 1, value: 800 },
    });
    expect(payload.conversionRate).toBe(0.286);
    expect(payload.averageDaysToClose).toBe(3);
    expect(payload.openByAge).toEqual([
      { bucket: "0-7 days", count: 1, value: 1000 },
      { bucket: "8-14 days", count: 1, value: 2000 },
      { bucket: "15-30 days", count: 1, value: 3000 },
      { bucket: "30+ days", count: 1, value: 4000 },
    ]);
    expect(payload.staleEstimates).toEqual([
      { id: 4, customer: "D", value: 4000, daysOld: 47 },
    ]);
    // Zero-activity "Admin Ghost" should be filtered out; soldById=77 filters to Jamie only
    expect(payload.salesFunnel).toEqual({
      totalSales: 2,
      averageCloseRate: 33.3,
      totalOpportunities: 6,
      averageClosedSale: 7500,
      byTechnician: [
        {
          id: 77,
          name: "Jamie Tech",
          totalSales: 2,
          closedAverageSale: 7500,
          closeRate: 50,
          salesOpportunity: 6,
          optionsPerOpportunity: 1.8,
        },
      ],
    });

    expect(getMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/estimates",
      expect.objectContaining({
        createdOnOrAfter: "2026-01-01T00:00:00.000Z",
        createdBefore: "2026-01-31T23:59:59.999Z",
        soldById: 77,
      }),
    );

    expect(postMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/report-category/technician-dashboard/reports/172/data",
      {
        parameters: [
          { name: "From", value: "2026-01-01" },
          { name: "To", value: "2026-01-31" },
        ],
      },
    );
  });

  it("retains the exact IDs of adjacent stale estimates above the safe integer range", async () => {
    const { handlers, getMock } = createContext();
    const ids = ["9007199254740992", "9007199254740993"];
    getMock.mockResolvedValue({
      data: ids.map(id => ({ id, status: "Open", total: 100, createdOn: "2026-01-01" })), hasMore: false,
    });
    const result = await getHandler(handlers, "intel_estimate_pipeline")({ endDate: "2026-03-01" });
    expect(payloadFrom(result).staleEstimates).toMatchObject(ids.map(id => ({ id })));
  });

  it("intel_estimate_pipeline returns warning and zeroed funnel on failure", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_estimate_pipeline");

    getMock.mockRejectedValue(new Error("pipeline unavailable"));
    postMock.mockResolvedValue({
      fields: [],
      data: [["Jordan Tech", 1, 1200, 0.5, 2, 1.1, 10, 0, 1200]],
      hasMore: false,
    });

    const result = await handler({ startDate: "2026-01-01", endDate: "2026-01-31" });
    const payload = payloadFrom(result);

    expect(payload.totalEstimates).toBe(0);
    expect(payload.pipeline).toEqual({
      open: { count: 0, value: 0 },
      sold: { count: 0, value: 0 },
      dismissed: { count: 0, value: 0 },
    });
    expect(payload.salesFunnel).toEqual({
      totalSales: 1,
      averageCloseRate: 50,
      totalOpportunities: 2,
      averageClosedSale: 1200,
      byTechnician: [
        {
          id: 10,
          name: "Jordan Tech",
          totalSales: 1,
          closedAverageSale: 1200,
          closeRate: 50,
          salesOpportunity: 2,
          optionsPerOpportunity: 1.1,
        },
      ],
    });
    expect(payload._warnings).toEqual(["Estimate data unavailable: pipeline unavailable"]);
  });

  it("intel_estimate_pipeline handles empty estimate data", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_estimate_pipeline");

    getMock.mockResolvedValue({ data: [], hasMore: false, page: 1 });
    postMock.mockResolvedValue({ fields: [], data: [], hasMore: false });

    const result = await handler({});
    const payload = payloadFrom(result);

    expect(payload.totalEstimates).toBe(0);
    expect(payload.conversionRate).toBe(0);
    expect(payload.averageDaysToClose).toBe(0);
    expect(payload.staleEstimates).toEqual([]);
    expect(payload.salesFunnel).toEqual({
      totalSales: 0,
      averageCloseRate: 0,
      totalOpportunities: 0,
      averageClosedSale: 0,
      byTechnician: [],
    });
    expectAllNumbersFinite(payload);
  });

  it("intel_estimate_pipeline returns report 172 sales funnel output shape", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_estimate_pipeline");

    getMock.mockResolvedValue({ data: [], hasMore: false, page: 1 });
    postMock.mockResolvedValue({
      fields: [],
      data: [
        ["Sam Keller", 2, 500, 0.4, 5, 1.2, 20, 0, 1000],
        ["Ria Brooks", 1, 1000, 0.6, 10, 1.6, 21, 0, 2000],
      ],
      hasMore: false,
    });

    const result = await handler({ startDate: "2026-01-01", endDate: "2026-01-31" });
    const payload = payloadFrom(result);

    expect(payload.salesFunnel).toEqual({
      totalSales: 3,
      averageCloseRate: 20,
      totalOpportunities: 15,
      averageClosedSale: 666.67,
      byTechnician: [
        {
          id: 20,
          name: "Sam Keller",
          totalSales: 2,
          closedAverageSale: 500,
          closeRate: 40,
          salesOpportunity: 5,
          optionsPerOpportunity: 1.2,
        },
        {
          id: 21,
          name: "Ria Brooks",
          totalSales: 1,
          closedAverageSale: 1000,
          closeRate: 60,
          salesOpportunity: 10,
          optionsPerOpportunity: 1.6,
        },
      ],
    });
  });

  it("intel_estimate_pipeline keeps existing metrics when report 172 fails", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_estimate_pipeline");

    getMock.mockImplementation(async (_path: string, params?: Record<string, unknown>) => {
      // fetchAllPagesBlind fires all pages simultaneously; only page 1 has data
      if (Number(params?.page ?? 1) > 1) {
        return { data: [], hasMore: false, page: Number(params?.page) };
      }
      return {
        data: [
          {
            id: 1,
            status: "Open",
            createdOn: "2026-01-10T08:00:00.000Z",
            total: 1000,
            customerName: "Alpha",
          },
          {
            id: 2,
            status: "Sold",
            createdOn: "2026-01-05T08:00:00.000Z",
            soldOn: "2026-01-06T08:00:00.000Z",
            total: 2000,
            customerName: "Beta",
          },
        ],
        hasMore: false,
        page: 1,
      };
    });
    postMock.mockRejectedValue(new Error("report outage"));

    const result = await handler({ startDate: "2026-01-01", endDate: "2026-01-31" });
    const payload = payloadFrom(result);

    expect(payload.totalEstimates).toBe(2);
    expect(payload.pipeline).toEqual({
      open: { count: 1, value: 1000 },
      sold: { count: 1, value: 2000 },
      dismissed: { count: 0, value: 0 },
    });
    expect(payload.conversionRate).toBe(0.5);
    expect(payload.salesFunnel).toEqual({
      totalSales: 0,
      averageCloseRate: 0,
      totalOpportunities: 0,
      averageClosedSale: 0,
      byTechnician: [],
    });
    expect(payload._warnings).toEqual([
      "Technician sales report (Report 172) unavailable: Report 172 page 1 failed: report outage",
    ]);
  });

  it("rejects repeated lead calls but counts distinct calls for the same job on retry", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_campaign_performance");
    const input = { startDate: "2026-12-12", endDate: "2026-12-13" };
    let secondId = "701";
    getMock.mockImplementation(async (path: string, { page }) => {
      if (path.endsWith("/campaigns")) return { data: [{ id: 1 }], hasMore: false };
      if (path.endsWith("/bookings")) return { data: [{ campaignId: 1 }], hasMore: false };
      if (path.endsWith("/calls")) return {
        page, totalCount: 2, hasMore: page === 1,
        data: [{ id: 9, jobNumber: "JOB", leadCall: { id: page === 1 ? 701 : secondId, campaign: { id: 1 } } }],
      };
      throw new Error("Unexpected path");
    });
    postMock.mockResolvedValue(EMPTY_REPORT);
    const repeated = await handler(input);
    expect(repeated.isError).toBe(true);
    expect(repeated.content[0].text).toMatch(/repeated call IDs/);
    secondId = "702";
    const result = payloadFrom(await handler(input));
    expect(result.totals).toMatchObject({ calls: 2, bookings: 1, bookingsPerCallRatio: 0.5 });
    expect(result.campaigns[0].calls).toBe(2);
  });

  it.each([
    [{ id: 10 }, { leadCall: { id: "10" } }],
    [{ id: 10, jobNumber: "JOB", leadCall: {} }],
    [{ id: 10, jobNumber: "JOB" }],
  ])("does not attribute ambiguous calls to a campaign: %j", async (...rows) => {
    const { handlers, getMock, postMock } = createContext();
    getMock.mockImplementation(async (path: string) => ({
      data: path.endsWith("/calls") ? rows : [], hasMore: false,
    }));
    postMock.mockResolvedValue(EMPTY_REPORT);
    const result = await getHandler(handlers, "intel_campaign_performance")({ startDate: "2026-12-12", endDate: "2026-12-13" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/call ID/);
  });

  it("keeps adjacent int64 campaign IDs separate when assigning calls and bookings", async () => {
    const { handlers, getMock, postMock } = createContext();
    const first = "9007199254740992";
    const second = "9007199254740993";
    getMock.mockImplementation(async (path: string) => {
      const data = path.endsWith("/campaigns") ? [{ id: first }, { id: second }]
        : path.endsWith("/calls") ? [{ leadCall: { id: 1, campaign: { id: first } } }]
        : [{ id: 7, campaignId: second }];
      return { data, hasMore: false };
    });
    postMock.mockResolvedValue(EMPTY_REPORT);
    const handler = getHandler(handlers, "intel_campaign_performance");
    const input = { startDate: "2026-12-12", endDate: "2026-12-13" };
    const result = payloadFrom(await handler(input));
    expect(result.totals).toMatchObject({ calls: 1, bookings: 1, unattributedCalls: 0, unattributedBookings: 0 });
    expect(result.campaigns).toMatchObject([{ id: first, calls: 1, bookings: 0 }, { id: second, calls: 0, bookings: 1 }]);
    expect((await handler({ ...input, campaignId: Number(second) })).isError).toBe(true);
  });

  it("intel_campaign_performance sorts by activity and keeps revenue in totals only", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_campaign_performance");

    getMock.mockImplementation(async (path: string, params?: Record<string, unknown>) => {
      if (path === "/tenant/{tenant}/campaigns") {
        return {
          data: [
            { id: 1, name: "zExisting Client" },
            { id: 2, name: "Google Ads - AC Repair" },
            { id: 3, name: "zYelp" },
          ],
          hasMore: false,
          page: 1,
        };
      }

      if (path === "/v3/tenant/{tenant}/calls") {
        // v3 calls nest campaign inside leadCall (matches real ST API structure)
        return {
          data: [
            { id: 0, leadCall: { id: 101, campaign: { id: 2, name: "Google Ads" } } },
            { id: 0, leadCall: { id: 102, campaign: { id: 2, name: "Google Ads" } } },
            { id: 0, leadCall: { id: 103, campaign: { id: 2, name: "Google Ads" } } },
            { id: 0, leadCall: { id: 104, campaign: { id: 2, name: "Google Ads" } } },
            { id: 0, leadCall: { id: 105, campaign: { id: 2, name: "Google Ads" } } },
            { id: 0, leadCall: { id: 106, campaign: { id: 1, name: "Existing Client" } } },
            { id: 0, leadCall: { id: 107, campaign: { id: 3, name: "Yelp" } } },
            { id: 0, leadCall: { id: 108, campaign: { id: 3, name: "Yelp" } } },
          ],
          hasMore: false,
          page: 1,
        };
      }

      if (path === "/tenant/{tenant}/bookings") {
        // fetchAllPagesBlind fires all pages simultaneously; only page 1 has data
        if (Number(params?.page ?? 1) > 1) {
          return { data: [], hasMore: false, page: Number(params?.page) };
        }
        return {
          data: [{ campaignId: 2 }, { campaignId: 2 }, { campaignId: 3 }],
          hasMore: false,
          page: 1,
        };
      }

      if (path === "/tenant/{tenant}/invoices") {
        return {
          data: [{ total: 1000 }, { total: 500 }, { total: 700 }],
          hasMore: false,
          page: 1,
        };
      }

      throw new Error(`Unexpected path: ${path}`);
    });

    postMock.mockImplementation(async (path: string) => {
      if (path === "/tenant/{tenant}/report-category/business-unit-dashboard/reports/175/data") {
        return {
          fields: REPORT_175_FIELDS,
          data: [
            ["HVAC", 1000, 0, 0, 0, 0, 0, 0, 1200, 200],
            ["Plumbing", 200, 0, 0, 0, 0, 0, 0, 300, 100],
          ],
          hasMore: false,
        };
      }

      if (path === "/tenant/{tenant}/report-category/business-unit-dashboard/reports/176/data") {
        return {
          fields: REPORT_176_FIELDS,
          data: [
            ["HVAC", 10, 4, 0.4, 2500, 5, 2, 0.4, 1200, 50, 2750, 25],
            ["Plumbing", 3, 1, 0.333, 1500, 2, 1, 0.5, 300, 0, 1800, 0],
            // Zero-activity BU — should be filtered out
            ["Admin", 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
          ],
          hasMore: false,
        };
      }

      throw new Error(`Unexpected path: ${path}`);
    });

    const result = await handler({
      startDate: "2026-01-01",
      endDate: "2026-01-31",
    });
    const payload = payloadFrom(result);

    expect(payload.campaigns).toEqual([
      {
        id: 2,
        name: "Google Ads - AC Repair",
        calls: 5,
        bookings: 2,
        bookingsPerCallRatio: 0.4,
        revenue: null,
        revenuePerCall: null,
      },
      {
        id: 3,
        name: "zYelp",
        calls: 2,
        bookings: 1,
        bookingsPerCallRatio: 0.5,
        revenue: null,
        revenuePerCall: null,
      },
      {
        id: 1,
        name: "zExisting Client",
        calls: 1,
        bookings: 0,
        bookingsPerCallRatio: 0,
        revenue: null,
        revenuePerCall: null,
      },
    ]);

    // Revenue now comes from Report 175 (row[8] = TotalRevenue per BU),
    // not invoice pagination. Mock data: HVAC row[8]=1200 + Plumbing row[8]=300 = 1500
    expect(payload.totals).toEqual({
      calls: 8,
      bookings: 3,
      bookingsPerCallRatio: 0.375,
      unattributedCalls: 0,
      unattributedBookings: 0,
      tenantRevenueForPeriod: 1500,
    });
    expect(payload._warnings).toEqual([PER_CAMPAIGN_REVENUE_WARNING]);

    // Zero-activity "Admin" BU should be filtered out
    expect(payload.leadGeneration).toHaveLength(2);
    expect(payload.leadGeneration).toEqual([
      {
        name: "HVAC",
        leadGenerationOpportunity: 10,
        leadsSet: 4,
        leadConversionRate: 0.4,
        averageLeadSale: 2500,
        replacementOpportunity: 5,
        replacementLeadsSet: 2,
        replacementLeadConversionRate: 0.4,
        membershipSales: 1200,
        adjustmentRevenue: 50,
        totalRevenue: 2750,
        nonJobRevenue: 25,
      },
      {
        name: "Plumbing",
        leadGenerationOpportunity: 3,
        leadsSet: 1,
        leadConversionRate: 0.333,
        averageLeadSale: 1500,
        replacementOpportunity: 2,
        replacementLeadsSet: 1,
        replacementLeadConversionRate: 0.5,
        membershipSales: 300,
        adjustmentRevenue: 0,
        totalRevenue: 1800,
        nonJobRevenue: 0,
      },
    ]);

    expect(getMock).toHaveBeenCalledWith(
      "/v3/tenant/{tenant}/calls",
      expect.objectContaining({
        createdOnOrAfter: "2026-01-01T00:00:00.000Z",
        createdBefore: "2026-01-31T23:59:59.999Z",
        active: "Any",
      }),
    );
    // Revenue now comes from Report 175 (POST) instead of invoice pagination (GET)
    expect(postMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/report-category/business-unit-dashboard/reports/175/data",
      {
        parameters: [
          { name: "From", value: "2026-01-01" },
          { name: "To", value: "2026-01-31" },
        ],
      },
    );

    expect(postMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/report-category/business-unit-dashboard/reports/176/data",
      {
        parameters: [
          { name: "From", value: "2026-01-01" },
          { name: "To", value: "2026-01-31" },
        ],
      },
    );
  });

  it("intel_campaign_performance continues when batch bookings endpoint fails", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_campaign_performance");

    getMock.mockImplementation(async (path: string) => {
      if (path === "/tenant/{tenant}/campaigns") {
        return {
          data: [{ id: 1, name: "Google Ads - AC Repair" }],
          hasMore: false,
          page: 1,
        };
      }

      if (path === "/v3/tenant/{tenant}/calls") {
        return {
          data: [
            { id: 0, leadCall: { id: 201, campaign: { id: 1, name: "Google Ads" } } },
            { id: 0, leadCall: { id: 202, campaign: { id: 1, name: "Google Ads" } } },
          ],
          hasMore: false,
          page: 1,
        };
      }

      if (path === "/tenant/{tenant}/bookings") {
        throw new Error("bookings unavailable");
      }

      if (path === "/tenant/{tenant}/invoices") {
        return { data: [{ total: 500 }], hasMore: false, page: 1 };
      }

      throw new Error(`Unexpected path: ${path}`);
    });

    postMock.mockResolvedValue({ fields: [], data: [], hasMore: false });

    const result = await handler({
      startDate: "2026-01-01",
      endDate: "2026-01-31",
    });
    const payload = payloadFrom(result);

    expect(payload.campaigns[0]).toEqual(
      expect.objectContaining({
        calls: 2,
        bookings: 0,
        revenue: null,
        bookingsPerCallRatio: 0,
      }),
    );
    // Revenue now comes from Report 175 (empty mock = 0), not invoice pagination
    expect(payload.totals.tenantRevenueForPeriod).toBe(0);
    // fetchAllPagesBlind catches per-page errors internally, so "Booking data unavailable"
    // is NOT surfaced via fetchWithWarning. Only the per-campaign revenue warning remains.
    expect(payload._warnings).toEqual([
      "Booking data unavailable: bookings unavailable",
      PER_CAMPAIGN_REVENUE_WARNING,
    ]);
  });

  it("intel_campaign_performance warns when Report 176 is unavailable", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_campaign_performance");

    getMock.mockImplementation(async (path: string) => {
      if (path === "/tenant/{tenant}/campaigns") {
        return {
          data: [{ id: 1, name: "Google Ads - AC Repair" }],
          hasMore: false,
          page: 1,
        };
      }

      if (path === "/v3/tenant/{tenant}/calls") {
        return {
          data: [{ id: 0, leadCall: { id: 301, campaign: { id: 1, name: "Google Ads" } } }],
          hasMore: false,
          page: 1,
        };
      }

      if (path === "/tenant/{tenant}/bookings") {
        return { data: [{ campaignId: 1 }], hasMore: false, page: 1 };
      }

      if (path === "/tenant/{tenant}/invoices") {
        return { data: [{ total: 250 }], hasMore: false, page: 1 };
      }

      throw new Error(`Unexpected path: ${path}`);
    });

    postMock.mockRejectedValue(new Error("lead report unavailable"));

    const result = await handler({
      startDate: "2026-01-01",
      endDate: "2026-01-31",
    });
    const payload = payloadFrom(result);

    expect(payload.leadGeneration).toEqual([]);
    // Both Report 175 (revenue) and 176 (lead gen) fail since postMock rejects all POSTs
    expect(payload._warnings).toEqual([
      "Revenue report (Report 175) unavailable: Report 175 page 1 failed: lead report unavailable",
      "Lead generation report (Report 176) unavailable: Report 176 page 1 failed: lead report unavailable",
      PER_CAMPAIGN_REVENUE_WARNING,
    ]);
  });

  it("intel_campaign_performance handles no campaign data", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_campaign_performance");

    getMock.mockImplementation(async (path: string) => {
      if (path === "/tenant/{tenant}/campaigns") {
        return { data: [], hasMore: false, page: 1 };
      }

      if (
        path === "/v3/tenant/{tenant}/calls" ||
        path === "/tenant/{tenant}/bookings" ||
        path === "/tenant/{tenant}/invoices"
      ) {
        return { data: [], hasMore: false, page: 1 };
      }

      throw new Error(`Unexpected path: ${path}`);
    });

    postMock.mockResolvedValue({ fields: [], data: [], hasMore: false });

    const result = await handler({
      startDate: "2026-01-01",
      endDate: "2026-01-31",
    });
    const payload = payloadFrom(result);

    expect(payload.campaigns).toEqual([]);
    expect(payload.totals).toEqual({
      calls: 0,
      bookings: 0,
      bookingsPerCallRatio: 0,
      unattributedCalls: 0,
      unattributedBookings: 0,
      tenantRevenueForPeriod: 0,
    });
    expect(payload.leadGeneration).toEqual([]);
    expect(payload._warnings).toEqual([PER_CAMPAIGN_REVENUE_WARNING]);
    expectAllNumbersFinite(payload);
  });

  it("intel_daily_snapshot computes counts, revenues, upcoming jobs, highlights, and date params", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_daily_snapshot");

    getMock.mockImplementation(async (path: string) => {
      if (path === "/tenant/{tenant}/appointments") {
        return {
          data: [
            { status: "Done" },
            { status: "Working" },
            { status: "Scheduled" },
            { status: "Canceled" },
          ],
          hasMore: false,
          page: 1,
        };
      }

      if (path === "/tenant/{tenant}/jobs") {
        return {
          data: [
            { status: "Completed" },
            { status: "InProgress" },
            { status: "Canceled" },
          ],
          hasMore: false,
          page: 1,
        };
      }

      if (path === "/tenant/{tenant}/invoices") {
        return {
          data: [{ total: 100 }, { total: 200 }],
          hasMore: false,
          page: 1,
        };
      }

      if (path === "/tenant/{tenant}/payments") {
        return {
          data: [{ amount: 120 }],
          hasMore: false,
          page: 1,
        };
      }

      if (path === "/tenant/{tenant}/estimates") {
        return {
          data: [{ total: 400 }, { total: 600 }],
          hasMore: false,
          page: 1,
        };
      }

      if (path === "/v3/tenant/{tenant}/calls") {
        return {
          data: [
            { leadCall: { id: 1, callType: "Booked", direction: "Outbound" } },
            { leadCall: { id: 2, callType: "booked", direction: "Outbound" } },
            { leadCall: { id: 3, callType: "Missed", direction: "Outbound" } },
            { leadCall: { id: 4, callType: "Abandoned", direction: "Outbound" } },
            { id: 5, status: "NoAnswer", direction: "Outbound" },
            { id: 6, bookingId: 9, direction: "Outbound" },
          ],
          hasMore: false,
          page: 1,
        };
      }

      throw new Error(`Unexpected path: ${path}`);
    });

    postMock.mockImplementation(async (path: string) => {
      if (path === "/tenant/{tenant}/report-category/operations/reports/163/data") {
        return {
          fields: [],
          data: [
            [
              "JOB-1001",
              "2026-03-05 09:00",
              "Acme Industries",
              "",
              "",
              "",
              "",
              "123 Main St",
              "",
              "",
              "HVAC Service",
              "Mike Johnson", "", "", false, "",
            ],
            [
              "JOB-1002",
              "2026-03-05 11:00",
              "Beta Homes",
              "",
              "",
              "",
              "",
              "456 Oak Ave",
              "",
              "",
              "Maintenance",
              "Nina Lopez", "", "", false, "",
            ],
          ],
          hasMore: false,
        };
      }

      throw new Error(`Unexpected path: ${path}`);
    });

    const result = await handler({ date: "2026-03-04" });
    const payload = payloadFrom(result);

    expect(payload.appointments).toEqual({
      total: 4,
      completed: 1,
      inProgress: 1,
      pending: 2,
    });
    expect(payload.jobs).toEqual({
      total: 3,
      completed: 1,
      inProgress: 1,
      canceled: 1,
    });
    expect(payload.revenue).toEqual({
      invoiced: 300,
      collected: 120,
      estimatesSold: 1000,
    });
    expect(payload.calls).toEqual({
      total: 6,
      booked: 3,
      missed: 3,
      inbound: { total: 0, answered: 0, abandoned: 0, markedBooked: 0, eligibleLeads: 0, creditedJobs: 0, bookingRate: null },
    });
    expect(payload.upcomingJobs).toEqual({
      total: 2,
      breakdownByJobType: [
        { jobType: "HVAC Service", count: 1 },
        { jobType: "Maintenance", count: 1 },
      ],
      jobs: [
        {
          jobNumber: "JOB-1001",
          scheduledDate: "2026-03-05 09:00",
          customerName: "Acme Industries",
          locationAddress: "123 Main St",
          jobType: "HVAC Service",
          assignedTechnicians: "Mike Johnson",
        },
        {
          jobNumber: "JOB-1002",
          scheduledDate: "2026-03-05 11:00",
          customerName: "Beta Homes",
          locationAddress: "456 Oak Ave",
          jobType: "Maintenance",
          assignedTechnicians: "Nina Lopez",
        },
      ],
    });
    expect(payload.highlights).toEqual([
      "1 of 4 appointments completed (25%)",
      "3 missed calls today may need follow-up",
      "2 jobs scheduled for tomorrow",
      "$1,000 in estimates sold",
    ]);

    expect(getMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/appointments",
      expect.objectContaining({
        startsOnOrAfter: "2026-03-04T00:00:00.000Z",
        startsBefore: "2026-03-05T00:00:00.000Z",
      }),
    );
    expect(postMock).toHaveBeenCalledWith(
      "/tenant/{tenant}/report-category/operations/reports/163/data",
      {
        parameters: [
          { name: "DateType", value: 6 },
          { name: "From", value: "2026-03-05" },
          { name: "To", value: "2026-03-05" },
        ],
      },
    );
  });

  it("separates all calls, inbound leads, and unique canonically credited jobs across pages", async () => {
    const { handlers, getMock, postMock } = createContext({ timezone: "America/New_York" });
    const createdOn = "2026-11-24T15:00:00Z";
    const leadCall = (id: number, callType: string, properties: Record<string, unknown> = {}) => ({
      id, callType, createdOn, direction: "Inbound", ...properties,
    });
    getMock.mockImplementation(async (path: string, params: Record<string, unknown>) => {
      if (path === "/v3/tenant/{tenant}/calls") {
        expect(params).toMatchObject({
          createdOnOrAfter: "2026-11-24T05:00:00.000Z",
          createdBefore: "2026-11-25T05:00:00.000Z", sort: "Id", active: "Any",
        });
        if (params.page === 1) {
          return { data: [
            { id: 9, jobNumber: "JOB-9", leadCall: leadCall(1, "Booked") },
            { id: 9, jobNumber: "JOB-9", leadCall: leadCall(2, "Booked") },
            { id: 0, leadCall: leadCall(3, "Abandoned", { duration: "00:01:00" }) },
          ], page: 1, totalCount: 8, hasMore: true };
        }
        return { data: [
          { id: 0, leadCall: leadCall(4, "Abandoned", { duration: "00:00:59.9" }) },
          { id: 0, leadCall: leadCall(5, "NotLead") },
          { id: 0, leadCall: leadCall(6, "Unbooked") },
          { id: 0, leadCall: leadCall(7, "NotLead", { direction: "Outbound" }) },
          { id: 0, active: false, leadCall: leadCall(8, "Unbooked") },
        ], page: 2, totalCount: 8, hasMore: false };
      }
      if (path === "/tenant/{tenant}/jobs" && params.ids === "9") {
        return { data: [{ id: 9, leadCallId: 1, partnerLeadCallId: null }], hasMore: false };
      }
      if (path === "/tenant/{tenant}/invoices") {
        expect(params).toMatchObject({
          invoicedOnOrAfter: "2026-11-24T00:00:00.000Z", invoicedOnBefore: "2026-11-24T23:59:59.999Z",
        });
        return { data: [{ total: 100 }], hasMore: false };
      }
      return { data: [], hasMore: false };
    });
    postMock.mockResolvedValue(EMPTY_REPORT);
    const result = await getHandler(handlers, "intel_daily_snapshot")({ date: "2026-11-24" });
    const payload = payloadFrom(result);
    expect(payload.revenue.invoiced).toBe(100);
    expect(payload.calls).toMatchObject({
      total: 8, booked: 2, missed: 2,
      inbound: { total: 6, answered: 4, abandoned: 2, eligibleLeads: 4, markedBooked: 2, creditedJobs: 1, bookingRate: 25 },
    });
    expect(getMock.mock.calls.filter(([path, params]) => path === "/tenant/{tenant}/jobs" && params.ids)).toHaveLength(1);
  });

  it.each([
    { broken: "duplicate call IDs", duplicate: true, conflict: false, warning: "repeated call IDs" },
    { broken: "unresolved canonical booking", duplicate: false, conflict: false, warning: "outside the confirmed call window" },
    { broken: "conflicting call and job records", duplicate: false, conflict: true, warning: "canonical job pointer disagree" },
  ])("withholds unverified metrics for $broken", async ({ duplicate, conflict, warning }) => {
    const { handlers, getMock, postMock } = createContext();
    const at = "2026-03-04T12:00:00Z";
    getMock.mockImplementation(async (path: string, params: Record<string, unknown>) => {
      if (path === "/v3/tenant/{tenant}/calls") {
        const secondPage = params.page === 2;
        return {
          data: [{ id: secondPage && conflict ? 10 : 9, jobNumber: "JOB", leadCall: {
            id: secondPage && !duplicate ? 2 : 1, direction: "Inbound", callType: "Booked", createdOn: at,
          } }],
          hasMore: !secondPage, page: params.page, totalCount: 2,
        };
      }
      if (path === "/tenant/{tenant}/jobs" && params.ids) {
        const jobs = [{ id: 9, leadCallId: conflict ? 2 : 99, partnerLeadCallId: null }];
        if (conflict) jobs.push({ id: 10, leadCallId: 2, partnerLeadCallId: null });
        return { data: jobs, hasMore: false };
      }
      return { data: [], hasMore: false };
    });
    postMock.mockResolvedValue(EMPTY_REPORT);

    const payload = payloadFrom(await getHandler(handlers, "intel_daily_snapshot")({ date: "2026-03-04" }));
    expect(payload.sourceAvailability.calls).toBe(duplicate ? "unavailable" : "partial");
    if (duplicate) {
      expect(payload.calls).toEqual({ total: null, booked: null, missed: null, inbound: null });

      expect(getMock.mock.calls.some(([path, params]) => path === "/tenant/{tenant}/jobs" && params.ids)).toBe(false);
    } else {
      expect(payload.calls).toMatchObject({
        total: 2, booked: 2,
        inbound: { eligibleLeads: 2, markedBooked: 2, creditedJobs: null, bookingRate: null },
      });
    }
    expect(payload._warnings).toContainEqual(expect.stringContaining(warning));
  });

  it("intel_daily_snapshot returns partial results and warnings when one feed fails", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_daily_snapshot");

    getMock.mockImplementation(async (path: string) => {
      if (path === "/v3/tenant/{tenant}/calls") {
        throw new Error("calls down");
      }

      return {
        data: [],
        hasMore: false,
        page: 1,
      };
    });

    postMock.mockResolvedValue(EMPTY_REPORT);

    const result = await handler({ date: "2026-03-04" });
    const payload = payloadFrom(result);

    expect(payload.calls).toEqual({ total: null, booked: null, missed: null, inbound: null });
    expect(payload.sourceAvailability.calls).toBe("unavailable");
    expect(payload.highlights).toContain("Call activity is unavailable");
    expect(payload.upcomingJobs).toEqual({ total: 0, breakdownByJobType: [], jobs: [] });
    expect(payload._warnings).toEqual([
      "Call data unavailable: calls down",
    ]);
  });

  it("discards a failed second invoice page, keeps independent amounts and caches only recovery", async () => {
    const { handlers, getMock, postMock } = createContext();
    const snapshot = getHandler(handlers, "intel_daily_snapshot");
    const input = { date: "2026-03-04" };
    let attempts = 0;
    getMock.mockImplementation(async (path: string, { page }) => {
      if (path.endsWith("/invoices")) {
        if (page === 1) return { data: [{ total: 25 }], hasMore: true };
        if (++attempts === 1) throw new Error("Page unavailable");
        return { data: [{ total: 45 }], hasMore: false };
      }
      return { data: path.endsWith("/payments") ? [{ amount: 15 }] : [], hasMore: false };
    });
    postMock.mockResolvedValue(EMPTY_REPORT);
    expect(payloadFrom(await snapshot(input))).toMatchObject({
      revenue: { invoiced: null, collected: 15, estimatesSold: 0 },
      sourceAvailability: { invoices: "unavailable", payments: "available", estimates: "available" },
      _warnings: [expect.stringContaining("Invoice data unavailable")],
    });
    const recovered = payloadFrom(await snapshot(input));
    expect(recovered.revenue.invoiced).toBe(70);
    expect(recovered.sourceAvailability.invoices).toBe("available");
    expect(recovered).not.toHaveProperty("_warnings");
    expect(payloadFrom(await snapshot(input))).toEqual(recovered);
    expect(attempts).toBe(2);
  });

  it("does not invent snapshot counts, amounts or highlights for denied feeds", async () => {
    const { handlers, getMock, postMock } = createContext();
    getMock.mockImplementation(async (path: string) => {
      if (path.endsWith("/invoices")) return { data: [{ total: 99 }], hasMore: false };
      throw new ServiceTitanApiError(403, "Denied", path);
    });
    postMock.mockRejectedValue(new ServiceTitanApiError(403, "Denied", "/reports/163"));
    const partial = payloadFrom(await getHandler(handlers, "intel_daily_snapshot")({ date: "2026-03-04" }));
    expect(partial).toMatchObject({
      appointments: { total: null, completed: null, inProgress: null, pending: null },
      jobs: { total: null, completed: null, inProgress: null, canceled: null },
      upcomingJobs: { total: null, jobs: null, breakdownByJobType: null },
      revenue: { invoiced: 99, collected: null, estimatesSold: null },
      sourceAvailability: {
        appointments: "unavailable", jobs: "unavailable", invoices: "available", payments: "unavailable",
        estimates: "unavailable", calls: "unavailable", upcomingJobs: "unavailable",
      },
    });
    expect(partial.highlights).toHaveLength(4);
    for (const highlight of partial.highlights) expect(highlight).toMatch(/unavailable/);
    expect(partial._warnings).toHaveLength(6);
  });

  it("refuses a skipped invoice when page size changes and caches only the corrected total", async () => {
    const { handlers, getMock, postMock } = createContext();
    const snapshot = getHandler(handlers, "intel_daily_snapshot");
    const input = { date: "2026-12-12" };
    const rows = [{ id: 1, total: 100 }, { id: 2, total: 200 }, { id: 3, total: 300 }];
    let reads = 0;
    getMock.mockImplementation(async (path: string, { page }) => {
      if (!path.endsWith("/invoices")) return { data: [], hasMore: false };
      const pageSize = ++reads === 2 ? 2 : 1;
      return {
        page, pageSize, totalCount: null, hasMore: page * pageSize < rows.length,
        data: rows.slice((page - 1) * pageSize, page * pageSize),
      };
    });
    postMock.mockResolvedValue(EMPTY_REPORT);
    const skipped = await snapshot(input);
    expect(skipped.isError).toBe(true);
    expect(skipped.content[0].text).toMatch(/page size/);
    expect(payloadFrom(await snapshot(input)).revenue.invoiced).toBe(600);
    expect(payloadFrom(await snapshot(input)).revenue.invoiced).toBe(600);
    expect(reads).toBe(5);
  });

  it("does not report or cache incomplete invoice revenue as a partial sum or a false zero", async () => {
    const { handlers, getMock, postMock } = createContext();
    const snapshot = getHandler(handlers, "intel_daily_snapshot");
    const input = { date: "2026-12-12" };
    let reads = 0;
    getMock.mockImplementation(async (path: string) => {
      if (!path.endsWith("/invoices")) return { data: [], hasMore: false };
      const data = [{ id: 1, total: 100 }, { id: 2, total: 200 }];
      return { data: ++reads === 1 ? data.slice(0, 1) : data, totalCount: 2, hasMore: false };
    });
    postMock.mockResolvedValue(EMPTY_REPORT);
    const short = await snapshot(input);
    expect(short.isError).toBe(true);
    expect(short.content[0].text).toMatch(/totalCount/);
    expect(payloadFrom(await snapshot(input)).revenue.invoiced).toBe(300);
    expect(payloadFrom(await snapshot(input)).revenue.invoiced).toBe(300);
    expect(reads).toBe(2);
  });

  it.each([
    ["invoices", { total: "100oops" }],
    ["payments", { amount: "1,250.00" }],
    ["estimates", { total: null }],
  ])("refuses invalid %s amounts instead of guessing a number", async (feed, row) => {
    const { handlers, getMock, postMock } = createContext();
    getMock.mockImplementation(async (path: string) => ({
      data: path.endsWith("/" + feed) ? [row] : [], hasMore: false,
    }));
    postMock.mockResolvedValue(EMPTY_REPORT);
    const result = await getHandler(handlers, "intel_daily_snapshot")({ date: "2026-12-01" });
    expect(result.isError).toBe(true);
    expect(result.content[0].text).toMatch(/invalid .*amount/i);
  });

  it("keeps actual zero amounts, numeric strings and credits distinct from missing amounts", async () => {
    const { handlers, getMock, postMock } = createContext();
    getMock.mockImplementation(async (path: string) => {
      const rows = path.endsWith("/invoices") ? [{ total: "20.50" }, { total: "-5.25" }]
        : path.endsWith("/payments") ? [{ amount: 0, total: 99 }]
        : path.endsWith("/estimates") ? [{ subtotal: "75" }] : [];
      return { data: rows, totalCount: rows.length, hasMore: false };
    });
    postMock.mockResolvedValue(EMPTY_REPORT);
    const result = await getHandler(handlers, "intel_daily_snapshot")({ date: "2026-12-01" });
    expect(payloadFrom(result).revenue).toEqual({ invoiced: 15.25, collected: 0, estimatesSold: 75 });
  });

  it("intel_daily_snapshot handles empty day without errors", async () => {
    const { handlers, getMock, postMock } = createContext();
    const handler = getHandler(handlers, "intel_daily_snapshot");

    getMock.mockResolvedValue({ data: [], hasMore: false, page: 1 });
    postMock.mockResolvedValue(EMPTY_REPORT);

    const result = await handler({ date: "2026-03-04" });
    const payload = payloadFrom(result);

    expect(payload.appointments).toEqual({ total: 0, completed: 0, inProgress: 0, pending: 0 });
    expect(payload.jobs).toEqual({ total: 0, completed: 0, inProgress: 0, canceled: 0 });
    expect(payload.revenue).toEqual({ invoiced: 0, collected: 0, estimatesSold: 0 });
    expect(payload.sourceAvailability).toEqual({
      appointments: "available", jobs: "available", invoices: "available", payments: "available",
      estimates: "available", calls: "available", upcomingJobs: "available",
    });
    expect(payload.calls).toEqual({
      total: 0, booked: 0, missed: 0,
      inbound: { total: 0, answered: 0, abandoned: 0, markedBooked: 0, eligibleLeads: 0, creditedJobs: 0, bookingRate: null },
    });
    expect(payload.upcomingJobs).toEqual({ total: 0, breakdownByJobType: [], jobs: [] });
    expect(payload.highlights).toEqual([
      "0 of 0 appointments completed (0%)",
      "No missed calls recorded today",
      "0 jobs scheduled for tomorrow",
      "$0 in estimates sold",
    ]);
    expect(payload.highlights.join(" ")).not.toContain("NaN");
    expect(payload.highlights.join(" ")).not.toContain("Infinity");
    expectAllNumbersFinite(payload);
  });

  it("intel_csr_performance avoids NaN when no CSR rows are returned", async () => {
    const { handlers, postMock } = createContext();
    const handler = getHandler(handlers, "intel_csr_performance");

    postMock.mockResolvedValue(EMPTY_REPORT);

    const result = await handler({ startDate: "2026-01-01", endDate: "2026-01-31" });
    const payload = payloadFrom(result);

    expect(payload.csrs).toEqual([]);
    expect(payload.teamAverages).toEqual({
      jobsBooked: 0,
      totalRevenue: 0,
      avgTicket: 0,
      completedJobs: 0,
      invoicedJobs: 0,
      canceledJobs: 0,
      openJobs: 0,
      completionRate: 0,
      invoiceRate: 0,
      cancellationRate: 0,
    });
    expectAllNumbersFinite(payload);
  });

  it("intel_labor_cost marks cost unavailable for the default five-column Report 166 layout", async () => {
    const { handlers, postMock } = createContext();
    const handler = getHandler(handlers, "intel_labor_cost");

    postMock.mockImplementation(async (path: string) => {
      if (path !== "/tenant/{tenant}/report-category/accounting/reports/166/data") {
        throw new Error(`Unexpected path: ${path}`);
      }

      return {
        fields: [],
        data: [["Jamie Tech", "2026-01-15", 1, 0, 0]],
        hasMore: false,
      };
    });

    const result = await handler({ startDate: "2026-01-01", endDate: "2026-01-31" });
    const payload = payloadFrom(result);

    expect(payload.avgHourlyRate).toBeNull();
    expect(payload.overtimePercent).toBe(0);
    expect(payload.totalGrossPay).toBeNull();
    expect(payload.costAvailability.available).toBe(false);
    expect(payload.employees[0]).toMatchObject({ name: "Jamie Tech", grossPay: null, avgHourlyRate: null });
    expectAllNumbersFinite(payload);
  });

  it("intel_labor_cost computes cost only for a configured report that exposes GrossPay", async () => {
    const { handlers, postMock } = createContext({
      reportBindings: { "166": { category: "custom", reportId: 9166 } },
    });
    postMock.mockResolvedValue({
      fields: reportFields("EmployeeName", "Date", "RegularHours", "OvertimeHours", "DoubleOvertimeHours", "GrossPay"),
      data: [["Jamie Tech", "2026-01-02", 8, 2, 0, 500]],
      hasMore: false,
    });
    const payload = payloadFrom(await getHandler(handlers, "intel_labor_cost")({ startDate: "2026-01-01", endDate: "2026-01-31" }));
    expect(postMock.mock.calls[0][0]).toContain("/custom/reports/9166/data");
    expect(payload.costAvailability.available).toBe(true);
    expect(payload.totalGrossPay).toBe(500);
    expect(payload.avgHourlyRate).toBe(50);
  });

  it("intel_invoice_tracking avoids NaN when no invoices are returned", async () => {
    const { handlers, postMock } = createContext();
    const handler = getHandler(handlers, "intel_invoice_tracking");

    postMock.mockResolvedValue(EMPTY_REPORT);

    const result = await handler({ startDate: "2026-01-01", endDate: "2026-01-31" });
    const payload = payloadFrom(result);

    expect(payload.sentCount).toBe(0);
    expect(payload.notSentCount).toBe(0);
    expect(payload.sendRate).toBe(0);
    expect(payload.totalAmountSent).toBe(0);
    expect(payload.totalAmountNotSent).toBe(0);
    expect(payload.notSentBreakdown).toEqual({
      byBusinessUnit: [],
      byTechnician: [],
    });
    expect(payload.highlights).toEqual([
      "All 0 invoices in the period were sent.",
    ]);
    expectAllNumbersFinite(payload);
  });
});
