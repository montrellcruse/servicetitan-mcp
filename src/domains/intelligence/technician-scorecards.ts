import { round, safeDivide, toNumber, toText } from "./helpers.js";
import type { ReportExecution, ReportRow } from "./report-executor.js";

function leadGeneration(row: ReportRow) {
  return {
    replacementOpps: Math.round(toNumber(row.ReplacementOpportunity)),
    leadsSet: Math.round(toNumber(row.LeadsSet)),
    avgLeadSale: round(toNumber(row.AverageLeadSale), 2),
    conversionRate: round(toNumber(row.ReplacementLeadConversionRate) * 100, 1),
    totalLeadSales: round(toNumber(row.TotalLeadSales), 2),
  };
}

function memberships(row: ReportRow) {
  return {
    opportunities: Math.round(toNumber(row.MembershipOpportunities)),
    sold: Math.round(toNumber(row.MembershipsSold)),
    conversionRate: round(toNumber(row.MembershipConversionRate) * 100, 1),
  };
}

function sales(total: unknown, average: unknown, closeRate: unknown) {
  return {
    totalSales: round(toNumber(total), 2),
    avgSale: round(toNumber(average), 2),
    closeRate: round(toNumber(closeRate) * 100, 1),
  };
}

interface Sections {
  revenue: ReportRow;
  productivity: ReportRow;
  leadGeneration: ReturnType<typeof leadGeneration>;
  memberships: ReturnType<typeof memberships>;
  salesFromTechLeads: ReturnType<typeof sales>;
  salesFromMarketingLeads: ReturnType<typeof sales>;
}

export type TechnicianReports = Record<keyof Sections, ReportExecution | null>;

interface Technician {
  name: string;
  nameSource: keyof Sections;
  sections: Partial<Sections>;
}

// Only active leads and memberships can contribute names and additional IDs.
// A later all-zero duplicate must not erase a previously active row.
function active<T extends Record<string, number>>(metrics: T): T | undefined {
  return Object.values(metrics).some(value => value !== 0) ? metrics : undefined;
}

function groupByTechnician(reports: TechnicianReports, filterId?: number): Map<number, Technician> {
  const technicians = new Map<number, Technician>();

  function collect<K extends keyof Sections>(key: K, project: (row: ReportRow) => Sections[K] | undefined) {
    for (const row of reports[key]?.data ?? []) {
      const id = toNumber(row.TechnicianId);
      if (id <= 0 || (filterId !== undefined && filterId !== id)) continue;
      const metrics = project(row);
      if (!metrics) continue;

      let tech = technicians.get(id);
      if (!tech) {
        tech = { name: "", nameSource: key, sections: {} };
        technicians.set(id, tech);
      }
      // The first contributing report owns the name. Within one report the
      // last matching row wins, as it does for each set of metrics.
      if (tech.nameSource === key) tech.name = toText(row.Name) ?? `Technician ${id}`;
      tech.sections[key] = metrics;
    }
  }

  collect("revenue", row => row);
  collect("productivity", row => row);
  collect("leadGeneration", row => active(leadGeneration(row)));
  collect("memberships", row => active(memberships(row)));
  collect("salesFromTechLeads", row => active(sales(
    row.TotalSalesFromTgl, row.ClosedAverageSaleFromTgl, row.CloseRateFromTgl,
  )));
  collect("salesFromMarketingLeads", row => active(sales(
    row.TotalSalesFromMarketingLeads, row.ClosedAverageSaleFromMarketingLeads, row.CloseRateFromMarketingLeads,
  )));
  return technicians;
}

const NO_LEADS = Object.freeze(leadGeneration({}));
const NO_MEMBERSHIPS = Object.freeze(memberships({}));
const NO_SALES = Object.freeze(sales(0, 0, 0));

function scorecard(id: number, { name, sections }: Technician, workingDays: number) {
  const { revenue, productivity } = sections;
  const convertedJobs = Math.round(toNumber(revenue?.ConvertedJobs));
  const card = {
    id, name,
    jobsCompleted: null,
    revenue: round(toNumber(revenue?.CompletedRevenue), 2),
    averageTicket: round(toNumber(revenue?.OpportunityJobAverage), 2),
    opportunities: Math.round(toNumber(revenue?.Opportunity)),
    convertedJobs,
    conversionRate: round(toNumber(revenue?.OpportunityConversionRate) * 100, 1),
    customerSatisfaction: round(toNumber(revenue?.CustomerSatisfaction), 2),
    revenuePerHour: round(toNumber(productivity?.RevenuePerHour), 2),
    billableEfficiency: round(toNumber(productivity?.BillableEfficiency), 3),
    recallsCaused: Math.round(toNumber(productivity?.RecallsCaused)),
    upsold: round(toNumber(productivity?.Upsold), 2),
    jobsPerDay: null,
    convertedJobsPerWeekday: workingDays > 0 ? round(convertedJobs / workingDays, 2) : null,
    leadGeneration: sections.leadGeneration ?? NO_LEADS,
    memberships: sections.memberships ?? NO_MEMBERSHIPS,
    salesFromTechLeads: sections.salesFromTechLeads ?? NO_SALES,
    salesFromMarketingLeads: sections.salesFromMarketingLeads ?? NO_SALES,
  };
  const hasActivity = convertedJobs > 0 || card.revenue !== 0 || card.opportunities > 0
    || card.customerSatisfaction > 0 || card.revenuePerHour > 0 || card.billableEfficiency > 0
    || card.recallsCaused > 0 || card.upsold > 0 || sections.leadGeneration || sections.memberships
    || sections.salesFromTechLeads || sections.salesFromMarketingLeads;
  return hasActivity ? card : undefined;
}

type Scorecard = NonNullable<ReturnType<typeof scorecard>>;

function teamAverages(cards: Scorecard[], hasPace: boolean) {
  function average(value: (card: Scorecard) => number, decimals = 2) {
    const total = cards.reduce((sum, card) => sum + value(card), 0);
    return round(safeDivide(total, cards.length), decimals);
  }

  function averageSales(source: "salesFromTechLeads" | "salesFromMarketingLeads") {
    return {
      totalSales: average(card => card[source].totalSales),
      avgSale: average(card => card[source].avgSale),
      closeRate: average(card => card[source].closeRate, 1),
    };
  }

  return {
    jobsCompleted: null,
    revenue: average(card => card.revenue),
    averageTicket: average(card => card.averageTicket),
    opportunities: average(card => card.opportunities),
    convertedJobs: average(card => card.convertedJobs),
    conversionRate: average(card => card.conversionRate, 1),
    customerSatisfaction: average(card => card.customerSatisfaction),
    revenuePerHour: average(card => card.revenuePerHour),
    billableEfficiency: average(card => card.billableEfficiency, 3),
    recallsCaused: average(card => card.recallsCaused),
    upsold: average(card => card.upsold),
    jobsPerDay: null,
    convertedJobsPerWeekday: hasPace ? average(card => card.convertedJobsPerWeekday ?? 0) : null,
    leadGeneration: {
      replacementOpps: average(card => card.leadGeneration.replacementOpps),
      leadsSet: average(card => card.leadGeneration.leadsSet),
      avgLeadSale: average(card => card.leadGeneration.avgLeadSale),
      conversionRate: average(card => card.leadGeneration.conversionRate, 1),
      totalLeadSales: average(card => card.leadGeneration.totalLeadSales),
    },
    memberships: {
      opportunities: average(card => card.memberships.opportunities),
      sold: average(card => card.memberships.sold),
      conversionRate: average(card => card.memberships.conversionRate, 1),
    },
    salesFromTechLeads: averageSales("salesFromTechLeads"),
    salesFromMarketingLeads: averageSales("salesFromMarketingLeads"),
  };
}

export function buildScorecards(reports: TechnicianReports, workingDays: number, filterId?: number) {
  const days = reports.revenue ? workingDays : 0;
  const cards: Scorecard[] = [];
  for (const [id, technician] of groupByTechnician(reports, filterId)) {
    const card = scorecard(id, technician, days);
    if (card) cards.push(card);
  }
  // Use every active technician in report order before ranking and limiting.
  const averages = teamAverages(cards, days > 0);
  if (reports.revenue) cards.sort((a, b) => b.revenue - a.revenue || a.id - b.id);
  return { cards, averages };
}
