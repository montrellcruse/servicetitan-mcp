import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { activeFilterParam, buildParams, dateFilterParams, paginationParams } from "../../utils.js";

const employeeTypeSchema = z.enum(["Technician", "Employee"]);

const payrollSettingPayloadSchema = z
  .object({
    employeeId: z.number().int().optional().describe("Linked employee ID"),
    active: z.boolean().optional().describe("Whether payroll settings are active"),
    payType: z.string().optional().describe("Pay type value"),
    payRate: z.number().optional().describe("Primary pay rate"),
    hourlyRate: z.number().optional().describe("Hourly pay rate"),
    overtimeRate: z.number().optional().describe("Overtime rate"),
    overtimeMultiplier: z.number().optional().describe("Overtime multiplier"),
    doubleTimeMultiplier: z.number().optional().describe("Double-time multiplier"),
    regularHoursPerWeek: z
      .number()
      .optional()
      .describe("Regular hours per week"),
    dailyOvertimeThresholdMinutes: z
      .number()
      .int()
      .optional()
      .describe("Daily overtime threshold in minutes"),
    weeklyOvertimeThresholdMinutes: z
      .number()
      .int()
      .optional()
      .describe("Weekly overtime threshold in minutes"),
    timesheetCodeId: z.number().int().optional().describe("Timesheet code ID"),
    laborWageTypeId: z.number().int().optional().describe("Labor wage type ID"),
    externalPayrollId: z.string().optional().describe("External payroll identifier"),
    startDate: z.string().optional().describe("Payroll setting start date/time"),
    endDate: z.string().optional().describe("Payroll setting end date/time"),
  })
  .passthrough();

const employeePayrollSettingsSchema = z.object({
  employeeId: z.number().int().describe("Employee ID"),
});

const technicianPayrollSettingsSchema = z.object({
  technicianId: z.number().int().describe("Technician ID"),
});

const employeePayrollSettingsUpdateSchema = employeePayrollSettingsSchema.extend({
  payload: payrollSettingPayloadSchema.optional().describe("Employee payroll settings payload"),
});

const technicianPayrollSettingsUpdateSchema = technicianPayrollSettingsSchema.extend({
  payload: payrollSettingPayloadSchema
    .optional()
    .describe("Technician payroll settings payload"),
});

const payrollSettingsListSchema = dateFilterParams(
  paginationParams(
    z.object({
      employeeType: employeeTypeSchema.optional().describe("Employee type"),
      ...activeFilterParam(),
    }),
  ),
);

export function registerPayrollSettingsTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "payroll_payroll_settings_employee_get",
    domain: "payroll",
    operation: "read",
    description: "Retrieve payroll settings for one employee by the required employee ID. Use payroll_payroll_settings_list to search across workers when the ID is unknown.",
    schema: employeePayrollSettingsSchema,
    request: (input) => client.get(
      `/tenant/{tenant}/employees/${input.employeeId}/payroll-settings`,
    ),
  });

  registerApiTool(registry, {
    name: "payroll_payroll_settings_employee_update",
    domain: "payroll",
    operation: "write",
    description: "Update payroll settings for an employee",
    schema: employeePayrollSettingsUpdateSchema,
    request: (input) => client.put(
      `/tenant/{tenant}/employees/${input.employeeId}/payroll-settings`,
      input.payload,
    ),
  });

  registerApiTool(registry, {
    name: "payroll_payroll_settings_list",
    domain: "payroll",
    operation: "read",
    description: "List one requested page of payroll-setting records across employees and technicians, with active, employee-type, created, and modified filters. Use the employee or technician get tool when a worker ID is known.",
    schema: payrollSettingsListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/payroll-settings",
      buildParams({
        employeeType: input.employeeType,
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        createdBefore: input.createdBefore,
        createdOnOrAfter: input.createdOnOrAfter,
        modifiedBefore: input.modifiedBefore,
        modifiedOnOrAfter: input.modifiedOnOrAfter,
        active: input.active,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "payroll_payroll_settings_technician_get",
    domain: "payroll",
    operation: "read",
    description: "Retrieve payroll settings for one technician by the required technician ID. Use payroll_payroll_settings_list to search across workers when the ID is unknown.",
    schema: technicianPayrollSettingsSchema,
    request: (input) => client.get(
      `/tenant/{tenant}/technicians/${input.technicianId}/payroll-settings`,
    ),
  });

  registerApiTool(registry, {
    name: "payroll_payroll_settings_technician_update",
    domain: "payroll",
    operation: "write",
    description: "Update payroll settings for a technician",
    schema: technicianPayrollSettingsUpdateSchema,
    request: (input) => client.put(
      `/tenant/{tenant}/technicians/${input.technicianId}/payroll-settings`,
      input.payload,
    ),
  });
}
