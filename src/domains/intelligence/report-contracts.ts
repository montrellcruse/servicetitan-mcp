import type { ServiceTitanClient } from "../../client.js";
import { getErrorMessage, isRecord } from "./helpers.js";

export interface ReportBinding { category: string; reportId: number }
export interface ReportContract extends ReportBinding {
  key: string;
  requiredParameters: readonly string[];
  fields: readonly string[];
  optionalFields?: readonly string[];
  parameterTypes?: Readonly<Record<string, string>>;
  collectionFields?: readonly string[];
  numericFields?: readonly string[];
  /** Some existing KPI calculations treat a missing upstream value as zero. */
  nullableNumericFields?: readonly string[];
  requiresBusinessUnitName?: boolean;
}

export const LABOR_HOUR_FIELDS = ["RegularHours", "OvertimeHours", "DoubleOvertimeHours"] as const;

export const INTELLIGENCE_REPORT_CONTRACTS = [
  {
    key: "162", category: "operations", reportId: 162,
    requiredParameters: ["DateType", "From", "To"],
    parameterTypes: { DateType: "Number" },
    fields: [
      "BookedBy", "JobNumber", "InvoiceNumber", "JobType", "CustomerName", "LocationAddress",
      "CustomerPhone", "JobSummary", "FirstDispatch", "JobStatus", "Campaign", "Total", "CampaignCategory",
      "IsPrevailingWageJob",
    ],
    nullableNumericFields: ["Total"],
  },
  {
    key: "163", category: "operations", reportId: 163,
    requiredParameters: ["DateType", "From", "To"],
    parameterTypes: { DateType: "Number" },
    fields: [
      "JobNumber", "ScheduledDate", "CustomerName", "CustomerAddress", "CustomerPhone", "CustomerEmail",
      "LocationName", "LocationAddress", "LocationPhone", "LocationEmail", "JobType",
      "AssignedTechnicians", "JobSummary", "Tags", "IsPrevailingWageJob", "CampaignCategory",
    ],
    collectionFields: ["AssignedTechnicians", "Tags"],
  },
  {
    key: "166", category: "accounting", reportId: 166,
    requiredParameters: ["From", "To"],
    fields: ["EmployeeName", "Date", ...LABOR_HOUR_FIELDS],
    optionalFields: ["GrossPay"],
    numericFields: [...LABOR_HOUR_FIELDS, "GrossPay"],
  },
  {
    key: "168", category: "technician-dashboard", reportId: 168,
    requiredParameters: ["From", "To"],
    fields: [
      "Name", "CompletedRevenue", "OpportunityJobAverage", "OpportunityConversionRate", "Opportunity",
      "ConvertedJobs", "CustomerSatisfaction", "TechnicianId", "AdjustmentRevenue",
      "CompletedRevenueWithAdjustments",
    ],
    nullableNumericFields: [
      "CompletedRevenue", "OpportunityJobAverage", "OpportunityConversionRate", "Opportunity",
      "ConvertedJobs", "CustomerSatisfaction",
    ],
  },
  {
    key: "169", category: "technician-dashboard", reportId: 169,
    requiredParameters: ["From", "To"],
    fields: [
      "Name", "ReplacementOpportunity", "LeadsSet", "AverageLeadSale", "ReplacementLeadConversionRate",
      "ReplacementLeadsSold", "TotalLeadSales", "AverageReplacementLeadSale", "TechnicianId",
    ],
    nullableNumericFields: [
      "ReplacementOpportunity", "LeadsSet", "AverageLeadSale", "ReplacementLeadConversionRate",
      "TotalLeadSales",
    ],
  },
  {
    key: "170", category: "technician-dashboard", reportId: 170,
    requiredParameters: ["From", "To"],
    fields: [
      "Name", "RevenuePerHour", "BillableEfficiency", "Upsold", "TasksPerOpportunity",
      "OptionsPerOpportunity", "RecallsCaused", "TechnicianId", "AdjustmentRevenue",
      "CompletedRevenueWithAdjustments",
    ],
    nullableNumericFields: ["RevenuePerHour", "BillableEfficiency", "Upsold", "RecallsCaused"],
  },
  {
    key: "171", category: "technician-dashboard", reportId: 171,
    requiredParameters: ["From", "To"],
    fields: [
      "Name", "MembershipOpportunities", "MembershipsSold", "MembershipConversionRate", "TechnicianId",
      "AdjustmentRevenue", "CompletedRevenueWithAdjustments",
    ],
    nullableNumericFields: ["MembershipOpportunities", "MembershipsSold", "MembershipConversionRate"],
  },
  {
    key: "172", category: "technician-dashboard", reportId: 172,
    requiredParameters: ["From", "To"],
    fields: [
      "Name", "TotalSales", "ClosedAverageSale", "CloseRate", "SalesOpportunity", "OptionsPerOpportunity",
      "TechnicianId", "AdjustmentRevenue", "CompletedRevenueWithAdjustments",
    ],
    nullableNumericFields: ["TotalSales", "ClosedAverageSale", "CloseRate", "SalesOpportunity", "OptionsPerOpportunity"],
  },
  {
    key: "173", category: "technician-dashboard", reportId: 173,
    requiredParameters: ["From", "To"],
    fields: [
      "Name", "TechnicianBusinessUnit", "TotalSalesFromTgl", "ClosedAverageSaleFromTgl",
      "CloseRateFromTgl", "OptionsPerOpportunityFromTgl", "TechnicianBusinessUnitId", "TechnicianDivision",
      "PaidTimeByBusinessUnit", "AdjustmentRevenue", "CompletedRevenueWithAdjustments", "TechnicianId",
    ],
    nullableNumericFields: ["TotalSalesFromTgl", "ClosedAverageSaleFromTgl", "CloseRateFromTgl"],
  },
  {
    key: "174", category: "technician-dashboard", reportId: 174,
    requiredParameters: ["From", "To"],
    fields: [
      "Name", "TotalSalesFromMarketingLeads", "ClosedAverageSaleFromMarketingLeads",
      "CloseRateFromMarketingLeads", "OptionsPerOpportunityFromMarketingLeads", "TechnicianId",
      "AdjustmentRevenue", "CompletedRevenueWithAdjustments",
    ],
    nullableNumericFields: ["TotalSalesFromMarketingLeads", "ClosedAverageSaleFromMarketingLeads", "CloseRateFromMarketingLeads"],
  },
  {
    key: "175", category: "business-unit-dashboard", reportId: 175,
    requiredParameters: ["From", "To"],
    fields: [
      "Name", "CompletedRevenue", "OpportunityJobAverage", "OpportunityConversionRate", "Opportunity",
      "ConvertedJobs", "CustomerSatisfaction", "AdjustmentRevenue", "TotalRevenue", "NonJobRevenue",
    ],
    requiresBusinessUnitName: true,
    numericFields: [
      "CompletedRevenue", "OpportunityConversionRate", "Opportunity", "ConvertedJobs", "AdjustmentRevenue",
      "TotalRevenue", "NonJobRevenue",
    ],
  },
  {
    key: "176", category: "business-unit-dashboard", reportId: 176,
    requiredParameters: ["From", "To"],
    fields: [
      "Name", "LeadGenerationOpportunity", "LeadsSet", "LeadConversionRate", "AverageLeadSale",
      "ReplacementOpportunity", "ReplacementLeadsSet", "ReplacementLeadConversionRate", "MembershipSales",
      "AdjustmentRevenue", "TotalRevenue", "NonJobRevenue",
    ],
    nullableNumericFields: [
      "LeadGenerationOpportunity", "LeadsSet", "LeadConversionRate", "AverageLeadSale",
      "ReplacementOpportunity", "ReplacementLeadsSet", "ReplacementLeadConversionRate", "MembershipSales",
      "AdjustmentRevenue", "TotalRevenue", "NonJobRevenue",
    ],
  },
  {
    key: "177", category: "business-unit-dashboard", reportId: 177,
    requiredParameters: ["From", "To"],
    fields: [
      "Name", "RevenuePerHour", "BillableEfficiency", "Upsold", "TasksPerOpportunity",
      "OptionsPerOpportunity", "RecallsCaused", "AdjustmentRevenue", "TotalRevenue", "NonJobRevenue",
    ],
    requiresBusinessUnitName: true,
    numericFields: [
      "RevenuePerHour", "BillableEfficiency", "Upsold", "TasksPerOpportunity", "OptionsPerOpportunity",
      "RecallsCaused", "AdjustmentRevenue", "TotalRevenue", "NonJobRevenue",
    ],
  },
  {
    key: "178", category: "business-unit-dashboard", reportId: 178,
    requiredParameters: ["From", "To"],
    fields: [
      "Name", "MembershipOpportunities", "MembershipsConverted", "MembershipConversionRate",
      "AdjustmentRevenue", "TotalRevenue", "NonJobRevenue",
    ],
    nullableNumericFields: ["MembershipOpportunities", "MembershipsConverted", "MembershipConversionRate"],
  },
  {
    key: "179", category: "business-unit-dashboard", reportId: 179,
    requiredParameters: ["From", "To"],
    fields: [
      "Name", "TotalSales", "ClosedAverageSale", "CloseRate", "SalesOpportunity", "OptionsPerOpportunity",
      "AdjustmentRevenue", "TotalRevenue", "NonJobRevenue",
    ],
    requiresBusinessUnitName: true,
    numericFields: [
      "TotalSales", "ClosedAverageSale", "CloseRate", "SalesOpportunity", "OptionsPerOpportunity",
      "AdjustmentRevenue", "TotalRevenue", "NonJobRevenue",
    ],
  },
  {
    key: "182", category: "marketing", reportId: 182,
    requiredParameters: ["From", "To"],
    fields: [
      "Name", "Suspended", "Canceled", "Expired", "Deleted", "Renewed", "Reactivated", "NewSales",
      "ActiveAtEnd",
    ],
    nullableNumericFields: ["Suspended", "Canceled", "Expired", "Deleted", "Renewed", "Reactivated", "NewSales", "ActiveAtEnd"],
  },
  {
    key: "2281", category: "operations", reportId: 2281,
    requiredParameters: ["From", "To"],
    fields: [
      "InvoiceNumber", "Customer", "EMail", "Amount", "InvoiceBalance", "CustomerBalance", "Project",
      "ProjectEmailed", "JobNumber", "JobType", "BusinessUnit", "Technician", "InvoicedOn", "EmailedOn",
    ],
    numericFields: ["Amount"],
  },
  {
    key: "2282", category: "operations", reportId: 2282,
    requiredParameters: ["From", "To"],
    fields: [
      "InvoiceNumber", "Customer", "EMail", "Amount", "InvoiceBalance", "CustomerBalance", "Project",
      "ProjectEmailed", "JobNumber", "JobType", "BusinessUnit", "Technician", "InvoicedOn",
    ],
    numericFields: ["Amount"],
  },
] as const satisfies readonly ReportContract[];

export type ReportKey = typeof INTELLIGENCE_REPORT_CONTRACTS[number]["key"];

const CONTRACTS = new Map<string, ReportContract>(INTELLIGENCE_REPORT_CONTRACTS.map((c) => [c.key, c]));

export function getReportContract(key: string): ReportContract {
  const contract = CONTRACTS.get(key);
  if (!contract) throw new Error(`Unknown intelligence report contract: ${key}`);
  return contract;
}

export function resolveReportBinding(
  key: string,
  overrides?: Record<string, ReportBinding>,
): ReportBinding {
  const contract = getReportContract(key);
  return overrides?.[key] ?? { category: contract.category, reportId: contract.reportId };
}

export interface ReportDefinition { parameters?: unknown[]; fields?: unknown[]; [key: string]: unknown }

export function validateReportDefinition(contract: ReportContract, definition: unknown): string[] {
  if (!isRecord(definition)) return ["definition is not an object"];
  const parameters = (Array.isArray(definition.parameters) ? definition.parameters : []).filter(isRecord);
  const parameterNames = new Set(parameters.map(parameter => parameter.name));
  const errors = contract.requiredParameters.filter((name) => !parameterNames.has(name))
    .map((name) => `missing required parameter ${name}`);
  for (const parameter of parameters) {
    const name = typeof parameter.name === "string" ? parameter.name : undefined;
    const sendsScalar = name !== undefined && contract.requiredParameters.includes(name);
    if (parameter.isRequired === true && !sendsScalar) {
      errors.push(name ? `unsupported required parameter ${name}` : "invalid required parameter metadata");
    }
    if (sendsScalar && parameter.isArray === true) {
      errors.push(`parameter ${name} expects an array where a scalar is required`);
    }
    const expected = name ? contract.parameterTypes?.[name] : undefined;
    if (expected && typeof parameter.dataType === "string" && parameter.dataType.toLowerCase() !== expected.toLowerCase()) {
      errors.push(`parameter ${name} has type ${parameter.dataType}; expected ${expected}`);
    }
  }
  try {
    const columns = readReportColumns(definition.fields, "definition");
    const missingFields = contract.fields.filter((name) => !columns.has(name));
    if (missingFields.length) errors.push(`missing required fields ${missingFields.join(", ")}`);
  } catch (error) {
    errors.push(getErrorMessage(error));
  }
  return errors;
}

export async function inspectReportDefinition(
  client: ServiceTitanClient,
  contract: ReportContract,
  overrides?: Record<string, ReportBinding>,
): Promise<{ binding: ReportBinding; definition: ReportDefinition; errors: string[] }> {
  const binding = resolveReportBinding(contract.key, overrides);
  const definition = await client.get(`/tenant/{tenant}/report-category/${binding.category}/reports/${binding.reportId}`);
  return { binding, definition: definition as ReportDefinition, errors: validateReportDefinition(contract, definition) };
}

export function readReportColumns(fields: unknown, label: string): Map<string, number> {
  if (!Array.isArray(fields)) throw new Error(`${label} returned invalid fields`);
  const columns = new Map<string, number>();
  for (const [index, field] of fields.entries()) {
    if (!isRecord(field) || typeof field.name !== "string" || field.name.trim().length === 0) {
      throw new Error(`${label} returned invalid field metadata`);
    }
    if (columns.has(field.name)) throw new Error(`${label} has duplicate field names`);
    columns.set(field.name, index);
  }
  return columns;
}
