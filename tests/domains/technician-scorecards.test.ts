import { describe, expect, it } from "vitest";
import type { ReportExecution, ReportRow } from "../../src/domains/intelligence/report-executor.js";
import { buildScorecards, type TechnicianReports } from "../../src/domains/intelligence/technician-scorecards.js";

function report(...data: ReportRow[]): ReportExecution {
  return {
    data, fields: new Set(Object.keys(data[0] ?? {})), optionalFieldWarnings: new Map(),
    page: 1, pageSize: 1000, hasMore: false, complete: true, pagesFetched: 1,
    binding: { category: "technician-dashboard", reportId: 168 },
  };
}

const empty: TechnicianReports = {
  revenue: null, productivity: null, leadGeneration: null,
  memberships: null, salesFromTechLeads: null, salesFromMarketingLeads: null,
};

describe("technician scorecard join", () => {
  it("prefers names from the first report and the last contributing duplicate within each report", () => {
    const { cards, averages } = buildScorecards({
      ...empty,
      revenue: report(
        { TechnicianId: "7", Name: "Original", CompletedRevenue: 100 },
        { TechnicianId: 7, Name: "Revised", CompletedRevenue: 200, ConvertedJobs: 5 },
      ),
      productivity: report({ TechnicianId: 7, Name: "Different", RevenuePerHour: 20 }),
      memberships: report(
        { TechnicianId: 7, MembershipsSold: 2 },
        { TechnicianId: 7, MembershipsSold: 0 },
        { TechnicianId: 8, MembershipsSold: 0 },
      ),
    }, 2);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      id: 7, name: "Revised", revenue: 200, revenuePerHour: 20,
      convertedJobsPerWeekday: 2.5, memberships: { sold: 2 },
    });
    expect(averages).toMatchObject({ revenue: 200, memberships: { sold: 2 } });
  });

  it("keeps report order without revenue and applies ID filters before calculating team metrics", () => {
    const reports = {
      ...empty,
      productivity: report(
        { TechnicianId: 17, RevenuePerHour: 100 },
        { TechnicianId: null, RevenuePerHour: 900 },
        { TechnicianId: 3, RevenuePerHour: 80 },
      ),
      salesFromTechLeads: report({ TechnicianId: 4, Name: "Sales only", TotalSalesFromTgl: 160 }),
    };
    const all = buildScorecards(reports, 5);
    expect(all.cards.map(card => card.id)).toEqual([17, 3, 4]);
    expect(all.averages.convertedJobsPerWeekday).toBeNull();
    const filtered = buildScorecards(reports, 5, 4);
    expect(filtered.cards).toHaveLength(1);
    expect(filtered.averages).toMatchObject({ revenuePerHour: 0, salesFromTechLeads: { totalSales: 160 } });
  });
});
