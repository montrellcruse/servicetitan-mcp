import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { buildParams, paginationParams } from "../../utils.js";

const payrollAdjustmentPayloadSchema = z.object({}).passthrough();

const createPayrollAdjustmentSchema = z.object({
  payload: payrollAdjustmentPayloadSchema.describe("Payroll adjustment create payload"),
});

const getPayrollAdjustmentSchema = z.object({
  id: z.number().int().describe("Payroll adjustment ID"),
  employeeType: z
    .enum(["Technician", "Employee"])
    .optional()
    .describe("Employee type"),
});

const listPayrollAdjustmentsSchema = paginationParams(
  z.object({
    employeeIds: z.string().optional().describe("Comma-delimited employee IDs"),
    postedOnOrAfter: z
      .string()
      .datetime()
      .optional()
      .describe("Filter adjustments posted on or after this UTC timestamp"),
    postedOnOrBefore: z
      .string()
      .datetime()
      .optional()
      .describe("Filter adjustments posted on or before this UTC timestamp"),
  }),
);

export function registerPayrollAdjustmentTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "payroll_payroll_adjustments_create",
    domain: "payroll",
    operation: "write",
    description: "Create a payroll adjustment",
    schema: createPayrollAdjustmentSchema.shape,
    request: (input) => client.post("/tenant/{tenant}/payroll-adjustments", input.payload),
  });

  registerApiTool(registry, {
    name: "payroll_payroll_adjustments_get",
    domain: "payroll",
    operation: "read",
    description: "Retrieve one payroll adjustment by its required ID. Use payroll_payroll_adjustments_list to search when the ID is unknown.",
    schema: getPayrollAdjustmentSchema.shape,
    request: (input) => client.get(`/tenant/{tenant}/payroll-adjustments/${input.id}`, {
      employeeType: input.employeeType,
    }),
  });

  registerApiTool(registry, {
    name: "payroll_payroll_adjustments_list",
    domain: "payroll",
    operation: "read",
    description: "List one requested page of payroll adjustments, optionally filtered by employee IDs and posted timestamp. Use payroll_payroll_adjustments_get for one known adjustment ID.",
    schema: listPayrollAdjustmentsSchema.shape,
    request: (input) => client.get(
      "/tenant/{tenant}/payroll-adjustments",
      buildParams({
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        employeeIds: input.employeeIds,
        postedOnOrAfter: input.postedOnOrAfter,
        postedOnOrBefore: input.postedOnOrBefore,
      }),
    ),
  });
}
