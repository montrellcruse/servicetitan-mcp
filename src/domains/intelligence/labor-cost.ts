import { z } from "../../schema.js";

import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { toolError, toolResult } from "../../utils.js";
import {
  fetchWithWarning,
  round,
  safeDivide,
  toDateRange,
  toNumber,
  toText,
} from "./helpers.js";
import { businessUnitFilter, technicianFilter } from "./resolvers.js";
import { executeReport, type ReportRow } from "./report-executor.js";

const laborCostSchema = z.object({
  startDate: z.string().describe("Start date (YYYY-MM-DD)"),
  endDate: z.string().describe("End date (YYYY-MM-DD)"),
  businessUnitId: z.number().int().optional().describe("Filter by business unit ID"),
  businessUnitName: z.string().optional().describe("Filter by business unit name (resolved via cache, e.g. 'HVAC'). Alternative to businessUnitId."),
  technicianId: z.number().int().optional().describe("Filter by technician ID"),
  technicianName: z.string().optional().describe("Filter by technician name (resolved via cache, e.g. 'John'). Alternative to technicianId."),
});

// Report 166 supplies hours by employee. It has no activity or business-unit
// dimension, so each summary has exactly one explicitly labelled breakdown.
const UNAVAILABLE_UNIT = "Unavailable from Report 166";

function emptyTotals() {
  return { regularHours: 0, overtimeHours: 0, doubleOvertimeHours: 0, grossPay: 0 };
}

type LaborTotals = ReturnType<typeof emptyTotals>;

interface Employee extends LaborTotals {
  name: string;
  entries: number;
  reportedHours: number;
}

function add(totals: LaborTotals, regular: number, overtime: number, double: number, pay: number): void {
  totals.regularHours += regular;
  totals.overtimeHours += overtime;
  totals.doubleOvertimeHours += double;
  totals.grossPay += pay;
}

function summarize(totals: LaborTotals, costAvailable: boolean) {
  const hours = totals.regularHours + totals.overtimeHours + totals.doubleOvertimeHours;
  return {
    totalHours: round(hours),
    regularHours: round(totals.regularHours),
    overtimeHours: round(totals.overtimeHours),
    doubleOvertimeHours: round(totals.doubleOvertimeHours),
    grossPay: costAvailable ? round(totals.grossPay) : null,
    avgHourlyRate: costAvailable ? round(safeDivide(totals.grossPay, hours)) : null,
  };
}

function summarizeEmployee(employee: Employee, costAvailable: boolean) {
  return {
    name: employee.name,
    businessUnits: [UNAVAILABLE_UNIT],
    ...summarize(employee, costAvailable),
    activityBreakdown: [{
      activity: "Reported hours",
      entries: employee.entries,
      hours: round(employee.reportedHours),
      grossPay: costAvailable ? round(employee.grossPay) : null,
      avgHourlyRate: costAvailable ? round(safeDivide(employee.grossPay, employee.reportedHours)) : null,
    }],
  };
}

function summarizeLabor(rows: readonly ReportRow[], costAvailable: boolean) {
  const byName = new Map<string, Employee>();
  const unit = emptyTotals();
  const reportedNames = new Set<string>();
  for (const row of rows) {
    const name = toText(row.EmployeeName) ?? "Unknown Employee";
    const key = name.toLowerCase();
    let employee = byName.get(key);
    if (!employee) {
      employee = { name, entries: 0, reportedHours: 0, ...emptyTotals() };
      byName.set(key, employee);
    }
    const regular = toNumber(row.RegularHours);
    const overtime = toNumber(row.OvertimeHours);
    const double = toNumber(row.DoubleOvertimeHours);
    const pay = costAvailable ? toNumber(row.GrossPay) : 0;
    employee.entries++;
    employee.reportedHours += regular + overtime + double;
    add(employee, regular, overtime, double, pay);
    add(unit, regular, overtime, double, pay);
    reportedNames.add(name);
  }

  const employees = Array.from(byName.values(), employee => summarizeEmployee(employee, costAvailable))
    .filter(employee => employee.totalHours !== 0 || (employee.grossPay ?? 0) !== 0)
    .sort((a, b) => (b.grossPay ?? 0) - (a.grossPay ?? 0) || b.totalHours - a.totalHours);

  // The unit counts distinct reported names and uses unrounded source rows.
  // Period totals instead reconcile to the displayed, rounded employee rows.
  const unitHours = unit.regularHours + unit.overtimeHours + unit.doubleOvertimeHours;
  const byBusinessUnit = rows.length ? [{
    name: UNAVAILABLE_UNIT,
    employeeCount: reportedNames.size,
    ...summarize(unit, costAvailable),
    overtimePercent: round(safeDivide(unit.overtimeHours + unit.doubleOvertimeHours, unitHours) * 100, 1),
  }] : [];

  const totals = emptyTotals();
  let hours = 0;
  for (const employee of employees) {
    add(totals, employee.regularHours, employee.overtimeHours, employee.doubleOvertimeHours, employee.grossPay ?? 0);
    hours += employee.totalHours;
  }
  return {
    employees, byBusinessUnit,
    totalGrossPay: costAvailable ? round(totals.grossPay) : null,
    totalHours: round(hours),
    regularHours: round(totals.regularHours),
    overtimeHours: round(totals.overtimeHours),
    doubleOvertimeHours: round(totals.doubleOvertimeHours),
  };
}

export function registerIntelligenceLaborCostTool(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registry.register({
    name: "intel_labor_cost",
    domain: "intelligence",
    operation: "read",
    optionalReadinessDomains: ["people", "settings"],
    reports: { required: ["166"] },
    description:
      "Summarize employee regular, overtime, double-overtime, and total hours from Report 166 for the selected date range. When the tenant report exposes GrossPay, the tool also derives cost and effective hourly rate; otherwise those fields are unavailable rather than estimated. Report execution may wait for per-report/client spacing, and source failures are returned in _warnings." +
      '\n\nExamples:\n- "What labor hours were reported this month?" -> startDate="2026-03-01", endDate="2026-04-01"\n- "Show overtime hours by employee for Q1" -> startDate="2026-01-01", endDate="2026-04-01"',
    schema: laborCostSchema.shape,
    handler: async (params) => {
      try {
        const input = laborCostSchema.parse(params);
        toDateRange(input.startDate, input.endDate, registry.timezone);
        const warnings: string[] = [];

        const effectiveBuId = await businessUnitFilter(client, input, warnings);
        const effectiveTechId = await technicianFilter(client, input, warnings);

        const reportParams: Array<{ name: string; value: string }> = [
          { name: "From", value: input.startDate },
          { name: "To", value: input.endDate },
        ];

        if (effectiveBuId !== undefined) {
          reportParams.push({
            name: "BusinessUnitId",
            value: String(effectiveBuId),
          });
        }

        if (effectiveTechId !== undefined) {
          reportParams.push({
            name: "TechnicianId",
            value: String(effectiveTechId),
          });
        }

        const reportResponse = await fetchWithWarning(
          warnings,
          "Labor cost report (Report 166)",
          () =>
            executeReport(client, "166", reportParams, registry.reportBindings),
          null,
        );

        const rows = reportResponse?.data ?? [];
        const grossPayWarning = reportResponse?.optionalFieldWarnings.get("GrossPay");
        if (grossPayWarning) warnings.push(grossPayWarning);
        const costAvailable = !grossPayWarning && (reportResponse?.fields.has("GrossPay") ?? false);
        const {
          totalGrossPay, totalHours, regularHours, overtimeHours, doubleOvertimeHours, employees, byBusinessUnit,
        } = summarizeLabor(rows, costAvailable);

        const result: Record<string, unknown> = {
          period: { start: input.startDate, end: input.endDate },
          totalGrossPay, totalHours, regularHours, overtimeHours, doubleOvertimeHours,
          avgHourlyRate: totalGrossPay === null ? null : round(safeDivide(totalGrossPay, totalHours)),
          costAvailability: {
            available: costAvailable,
            reason: costAvailable
              ? "GrossPay is present in the configured report binding."
              : grossPayWarning ?? "ServiceTitan Report 166 provides hours but no gross-pay field; labor cost cannot be calculated from this source.",
          },
          overtimePercent: round(
            safeDivide(overtimeHours + doubleOvertimeHours, totalHours) * 100,
            1,
          ),
          employees,
          byBusinessUnit,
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
