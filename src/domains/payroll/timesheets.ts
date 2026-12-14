import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import {
  activeFilterParam,
  buildParams,
  dateFilterParams,
  paginationParams,
  sortParam,
} from "../../utils.js";

const timesheetCodeListSchema = paginationParams(
  dateFilterParams(
    z.object({
      ...activeFilterParam(),
      ...sortParam(["Id", "ModifiedOn", "CreatedOn"]),
    }),
  ),
);

const timesheetCodeGetSchema = z.object({
  id: z.number().int().describe("Timesheet code ID"),
});

const jobTimesheetPayloadSchema = z
  .object({
    technicianId: z.number().int().optional().describe("Technician ID"),
    employeeId: z.number().int().optional().describe("Employee ID"),
    employeeType: z
      .enum(["Technician", "Employee"])
      .optional()
      .describe("Employee type"),
    startedOn: z.string().datetime().optional().describe("Start timestamp"),
    endedOn: z.string().datetime().optional().describe("End timestamp"),
    durationMinutes: z.number().int().optional().describe("Duration in minutes"),
    timesheetCodeId: z.number().int().optional().describe("Timesheet code ID"),
    payrollId: z.number().int().optional().describe("Payroll ID"),
    note: z.string().optional().describe("Timesheet note"),
    memo: z.string().optional().describe("Timesheet memo"),
    active: z.boolean().optional().describe("Whether timesheet is active"),
  })
  .passthrough();

const createJobTimesheetSchema = z.object({
  jobId: z.number().int().describe("Job ID"),
  payload: jobTimesheetPayloadSchema
    .optional()
    .describe("Optional payload for job timesheet creation"),
});

const jobTimesheetsListSchema = paginationParams(
  dateFilterParams(
    z.object({
      jobId: z.number().int().describe("Job ID"),
      technicianId: z.number().int().optional().describe("Technician ID"),
      startedOn: z
        .string()
        .datetime()
        .optional()
        .describe("Filter by started-on date/time"),
      endedOn: z.string().datetime().optional().describe("Filter by ended-on date/time"),
      ...sortParam(["Id", "ModifiedOn", "CreatedOn"]),
    }),
  ),
);

const jobsTimesheetsListSchema = paginationParams(
  dateFilterParams(
    z.object({
      jobIds: z.string().optional().describe("Comma-delimited job IDs"),
      technicianId: z.number().int().optional().describe("Technician ID"),
      startedOn: z
        .string()
        .datetime()
        .optional()
        .describe("Filter by started-on date/time"),
      endedOn: z.string().datetime().optional().describe("Filter by ended-on date/time"),
      ...sortParam(["Id", "ModifiedOn", "CreatedOn"]),
    }),
  ),
);

const updateJobTimesheetSchema = z.object({
  jobId: z.number().int().describe("Job ID"),
  id: z.number().int().describe("Job timesheet ID"),
  payload: jobTimesheetPayloadSchema
    .optional()
    .describe("Payload for updating a job timesheet"),
});

const nonJobTimesheetsListSchema = paginationParams(
  dateFilterParams(
    z.object({
      employeeId: z.number().int().optional().describe("Employee ID"),
      employeeType: z
        .enum(["Technician", "Employee"])
        .optional()
        .describe("Employee type"),
      ...activeFilterParam(),
      ...sortParam(["Id", "ModifiedOn", "CreatedOn"]),
    }),
  ),
);

const nonJobTimesheetIdSchema = z.object({
  id: z.number().int().describe("Non-job timesheet ID"),
});

const nonJobTimesheetPayloadSchema = z
  .object({
    employeeId: z.number().int().optional().describe("Employee ID"),
    employeeType: z
      .enum(["Technician", "Employee"])
      .optional()
      .describe("Employee type"),
    startedOn: z.string().datetime().optional().describe("Start timestamp"),
    endedOn: z.string().datetime().optional().describe("End timestamp"),
    durationMinutes: z.number().int().optional().describe("Duration in minutes"),
    timesheetCodeId: z.number().int().optional().describe("Timesheet code ID"),
    payrollId: z.number().int().optional().describe("Payroll ID"),
    note: z.string().optional().describe("Timesheet note"),
    memo: z.string().optional().describe("Timesheet memo"),
    active: z.boolean().optional().describe("Whether timesheet is active"),
  })
  .passthrough();

const createNonJobTimesheetSchema = nonJobTimesheetPayloadSchema;

const updateNonJobTimesheetSchema = nonJobTimesheetPayloadSchema.extend({
  id: z.number().int().describe("Non-job timesheet ID"),
});

export function registerPayrollTimesheetTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "payroll_timesheet_codes_get",
    domain: "payroll",
    operation: "read",
    description: "Retrieve one timesheet code by its required ID. Use payroll_timesheet_codes_list to search when the ID is unknown.",
    schema: timesheetCodeGetSchema.shape,
    request: (input) => client.get(`/tenant/{tenant}/timesheet-codes/${input.id}`),
  });

  registerApiTool(registry, {
    name: "payroll_timesheet_codes_list",
    domain: "payroll",
    operation: "read",
    description: "Retrieve one requested page of timesheet codes. Use the available filters to narrow results and request subsequent pages explicitly.",
    schema: timesheetCodeListSchema.shape,
    request: (input) => client.get(
      "/tenant/{tenant}/timesheet-codes",
      buildParams({
        createdBefore: input.createdBefore,
        createdOnOrAfter: input.createdOnOrAfter,
        modifiedBefore: input.modifiedBefore,
        modifiedOnOrAfter: input.modifiedOnOrAfter,
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        active: input.active,
        sort: input.sort,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "payroll_timesheets_non_job_create",
    domain: "payroll",
    operation: "write",
    description: "Create a non-job timesheet",
    schema: createNonJobTimesheetSchema,
    request: (input) => client.post(
      "/tenant/{tenant}/non-job-timesheets",
      buildParams(input),
    ),
  });

  registerApiTool(registry, {
    name: "payroll_timesheets_non_job_get",
    domain: "payroll",
    operation: "read",
    description: "Retrieve one non-job timesheet by its required ID. Use payroll_timesheets_non_job_list to search by employee, active state, or record dates when the ID is unknown.",
    schema: nonJobTimesheetIdSchema,
    request: (input) => client.get(`/tenant/{tenant}/non-job-timesheets/${input.id}`),
  });

  registerApiTool(registry, {
    name: "payroll_timesheets_create_job",
    domain: "payroll",
    operation: "write",
    description: "Create a job timesheet",
    schema: createJobTimesheetSchema.shape,
    request: (input) => client.post(
      `/tenant/{tenant}/jobs/${input.jobId}/timesheets`,
      input.payload,
    ),
  });

  registerApiTool(registry, {
    name: "payroll_timesheets_job_list",
    domain: "payroll",
    operation: "read",
    description: "List one requested page of timesheets attached to a required job. Use this when the job ID is known; use payroll_timesheets_jobs_list to search across optional comma-delimited job IDs.",
    schema: jobTimesheetsListSchema.shape,
    request: (input) => client.get(
      `/tenant/{tenant}/jobs/${input.jobId}/timesheets`,
      buildParams({
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        createdBefore: input.createdBefore,
        createdOnOrAfter: input.createdOnOrAfter,
        modifiedBefore: input.modifiedBefore,
        modifiedOnOrAfter: input.modifiedOnOrAfter,
        technicianId: input.technicianId,
        startedOn: input.startedOn,
        endedOn: input.endedOn,
        sort: input.sort,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "payroll_timesheets_jobs_list",
    domain: "payroll",
    operation: "read",
    description: "List one requested page of job timesheets across jobs, optionally filtered by comma-delimited job IDs. Use payroll_timesheets_job_list when retrieving timesheets for one required job.",
    schema: jobsTimesheetsListSchema.shape,
    request: (input) => client.get(
      "/tenant/{tenant}/jobs/timesheets",
      buildParams({
        jobIds: input.jobIds,
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        createdBefore: input.createdBefore,
        createdOnOrAfter: input.createdOnOrAfter,
        modifiedBefore: input.modifiedBefore,
        modifiedOnOrAfter: input.modifiedOnOrAfter,
        technicianId: input.technicianId,
        startedOn: input.startedOn,
        endedOn: input.endedOn,
        sort: input.sort,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "payroll_timesheets_job_update",
    domain: "payroll",
    operation: "write",
    description: "Update a job timesheet",
    schema: updateJobTimesheetSchema.shape,
    request: (input) => client.put(
      `/tenant/{tenant}/jobs/${input.jobId}/timesheets/${input.id}`,
      input.payload,
    ),
  });

  registerApiTool(registry, {
    name: "payroll_timesheets_non_job_list",
    domain: "payroll",
    operation: "read",
    description: "List one requested page of non-job timesheets, optionally filtered by employee, employee type, dates, or active state. These records are not attached to jobs; use the job timesheet tools for job labor.",
    schema: nonJobTimesheetsListSchema.shape,
    request: (input) => client.get(
      "/tenant/{tenant}/non-job-timesheets",
      buildParams({
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        createdBefore: input.createdBefore,
        createdOnOrAfter: input.createdOnOrAfter,
        modifiedBefore: input.modifiedBefore,
        modifiedOnOrAfter: input.modifiedOnOrAfter,
        employeeId: input.employeeId,
        employeeType: input.employeeType,
        active: input.active,
        sort: input.sort,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "payroll_timesheets_non_job_update",
    domain: "payroll",
    operation: "write",
    description: "Update a non-job timesheet",
    schema: updateNonJobTimesheetSchema,
    request: ({ id, ...payload }) => client.put(
      `/tenant/{tenant}/non-job-timesheets/${id}`,
      buildParams(payload),
    ),
  });

  registerApiTool(registry, {
    name: "payroll_timesheets_non_job_delete",
    domain: "payroll",
    operation: "delete",
    description: "Delete a non-job timesheet",
    schema: nonJobTimesheetIdSchema,
    request: async (input) => {
      await client.delete(`/tenant/{tenant}/non-job-timesheets/${input.id}`);
      return {
        success: true,
        message: "Non-job timesheet deleted",
      };
    },
  });
}
