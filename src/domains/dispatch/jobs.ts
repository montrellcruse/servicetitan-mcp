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
  optionalBody,
} from "../../utils.js";

const jobStatusSchema = z.enum([
  "Scheduled",
  "Dispatched",
  "InProgress",
  "Hold",
  "Completed",
  "Canceled",
]);

const appointmentStatusSchema = z.enum([
  "Scheduled",
  "Dispatched",
  "Working",
  "Hold",
  "Done",
  "Canceled",
]);

const jobPrioritySchema = z.enum(["Low", "Normal", "High", "Urgent"]);

const externalDataEntrySchema = z.object({
  key: z.string().optional().describe("External data key"),
  value: z.string().optional().describe("External data value"),
});

const customFieldValueSchema = z.object({
  typeId: z.number().int().optional().describe("Custom field type ID"),
  name: z.string().optional().describe("Custom field name"),
  value: z.string().optional().describe("Custom field value"),
});

const jobCreateAppointmentSchema = z.object({
  start: z.string().datetime().describe("Appointment start timestamp"),
  end: z.string().datetime().describe("Appointment end timestamp"),
  arrivalWindowStart: z
    .string()
    .datetime()
    .optional()
    .describe("Arrival window start timestamp"),
  arrivalWindowEnd: z
    .string()
    .datetime()
    .optional()
    .describe("Arrival window end timestamp"),
  technicianIds: z
    .array(z.number().int())
    .min(1)
    .optional()
    .describe("Technician IDs assigned to the appointment"),
});

const jobWritePayloadSchema = z.object({
  number: z.string().optional().describe("Job number"),
  projectId: z.number().int().optional().describe("Project ID"),
  bookingId: z.number().int().optional().describe("Booking ID"),
  customerId: z.number().int().optional().describe("Customer ID"),
  locationId: z.number().int().optional().describe("Location ID"),
  soldById: z.number().int().optional().describe("Selling technician ID"),
  jobTypeId: z.number().int().optional().describe("Job type ID"),
  campaignId: z.number().int().optional().describe("Campaign ID"),
  businessUnitId: z.number().int().optional().describe("Business unit ID"),
  status: jobStatusSchema.optional().describe("Job status"),
  priority: jobPrioritySchema.optional().describe("Job priority"),
  summary: z.string().optional().describe("Job summary"),
  noCharge: z.boolean().optional().describe("Whether this job is no-charge"),
  externalData: z.array(externalDataEntrySchema).optional().describe("External data entries"),
  customFields: z.array(customFieldValueSchema).optional().describe("Custom field values"),
  tagTypeIds: z.array(z.number().int()).optional().describe("Tag type IDs"),
});

const jobCreateSchema = jobWritePayloadSchema.extend({
  customerId: z.number().int().describe("Customer ID"),
  locationId: z.number().int().describe("Location ID"),
  businessUnitId: z.number().int().describe("Business unit ID"),
  jobTypeId: z.number().int().describe("Job type ID"),
  campaignId: z.number().int().describe("Campaign ID"),
  priority: jobPrioritySchema.describe("Job priority"),
  appointments: z
    .array(jobCreateAppointmentSchema)
    .min(1)
    .describe("Appointments to create with the job"),
});

const jobIdSchema = z.object({
  id: z.number().int().describe("Job ID"),
});

const jobGetSchema = jobIdSchema.extend({
  externalDataApplicationGuid: z
    .string()
    .uuid()
    .optional()
    .describe("External data application GUID"),
});

const jobUpdateSchema = jobIdSchema.extend({
  ...jobWritePayloadSchema.shape,
  summaryOfWork: z
    .string()
    .optional()
    .describe("Summary of work completed on the job. Private preview: available for specific accounts only."),
});

const jobEquipmentBulkSchema = jobIdSchema.extend({
  equipmentIds: z
    .array(z.number().int())
    .min(1)
    .describe("Installed equipment IDs to attach or detach"),
});

const jobEquipmentDetachSchema = jobIdSchema.extend({
  equipmentId: z.number().int().describe("Installed equipment ID to detach"),
});

const jobAttachmentCreateSchema = jobIdSchema.extend({
  file: z.string().describe("Base64-encoded attachment file"),
  fileName: z.string().optional().describe("Attachment file name"),
  contentType: z.string().optional().describe("Attachment content type"),
});

const jobAttachmentIdSchema = z.object({
  id: z.number().int().describe("Job attachment ID"),
});

const jobCreateNoteSchema = jobIdSchema.extend({
  text: z.string().describe("Note text"),
});

const jobCreateMessageSchema = jobIdSchema.extend({
  message: z.string().describe("Message content"),
});

const jobsCancelReasonsSchema = z.object({
  ids: z
    .string()
    .optional()
    .describe("Comma-separated cancel reason IDs (maximum 50)"),
});

function withDescribedDateFilters<T extends z.ZodRawShape>(schema: z.ZodObject<T>) {
  return dateFilterParams(schema).extend({
    createdBefore: z
      .string()
      .datetime()
      .optional()
      .describe("Return items created before this UTC timestamp"),
    createdOnOrAfter: z
      .string()
      .datetime()
      .optional()
      .describe("Return items created on or after this UTC timestamp"),
    modifiedBefore: z
      .string()
      .datetime()
      .optional()
      .describe("Return items modified before this UTC timestamp"),
    modifiedOnOrAfter: z
      .string()
      .datetime()
      .optional()
      .describe("Return items modified on or after this UTC timestamp"),
  });
}

const jobAttachmentListSchema = paginationParams(
  z.object({
    ...sortParam(["Id", "CreatedOn"]),
    jobId: z.number().int().describe("Job ID"),
    createdBefore: z.string().datetime({ offset: true }).optional().describe("Return items created before this UTC timestamp"),
    createdOnOrAfter: z.string().datetime({ offset: true }).optional().describe("Return items created on or after this UTC timestamp"),
  }),
);

const reasonListSchema = paginationParams(
  withDescribedDateFilters(
    z.object({
      ...activeFilterParam(),
      ...sortParam(["Id", "ModifiedOn", "CreatedOn"]),
    }),
  ),
);

const jobsListSchema = paginationParams(
  withDescribedDateFilters(
    z.object({
      ...sortParam(["Id", "ModifiedOn", "CreatedOn", "Priority"]),
      ids: z.string().optional().describe("Comma-separated job IDs (maximum 50)"),
      number: z.string().optional().describe("Filter by job number"),
      projectId: z.number().int().optional().describe("Filter by project ID"),
      bookingId: z.number().int().optional().describe("Filter by booking ID"),
      jobStatus: jobStatusSchema.optional().describe("Job status filter"),
      appointmentStatus: appointmentStatusSchema
        .optional()
        .describe("Appointment status filter"),
      priority: jobPrioritySchema.optional().describe("Job priority filter"),
      firstAppointmentStartsOnOrAfter: z
        .string()
        .datetime()
        .optional()
        .describe("Return jobs whose first appointment starts on or after this UTC timestamp"),
      firstAppointmentStartsBefore: z
        .string()
        .datetime()
        .optional()
        .describe("Return jobs whose first appointment starts before this UTC timestamp"),
      appointmentStartsOnOrAfter: z
        .string()
        .datetime()
        .optional()
        .describe("Return jobs with any appointment on or after this UTC timestamp"),
      appointmentStartsBefore: z
        .string()
        .datetime()
        .optional()
        .describe("Return jobs with any appointment before this UTC timestamp"),
      technicianId: z.number().int().optional().describe("Filter by technician ID"),
      customerId: z.number().int().optional().describe("Filter by customer ID"),
      locationId: z.number().int().optional().describe("Filter by location ID"),
      soldById: z.number().int().optional().describe("Filter by selling technician ID"),
      jobTypeId: z.number().int().optional().describe("Filter by job type ID"),
      campaignId: z.number().int().optional().describe("Filter by campaign ID"),
      businessUnitId: z.number().int().optional().describe("Filter by business unit ID"),
      invoiceId: z.number().int().optional().describe("Filter by invoice ID"),
      equipmentIds: z
        .string()
        .optional()
        .describe("Comma-separated installed equipment IDs; returns jobs with at least one attached equipment item"),
      completedOnOrAfter: z
        .string()
        .datetime()
        .optional()
        .describe("Return jobs completed on or after this UTC timestamp"),
      completedBefore: z
        .string()
        .datetime()
        .optional()
        .describe("Return jobs completed before this UTC timestamp"),
      tagTypeIds: z
        .string()
        .optional()
        .describe("Comma-separated tag type IDs"),
      externalDataApplicationGuid: z
        .string()
        .uuid()
        .optional()
        .describe("External data application GUID"),
      externalDataKey: z.string().optional().describe("External data key"),
      externalDataValues: z
        .string()
        .optional()
        .describe("External data values (comma-separated, maximum 50)"),
      hasUnusedAppointments: z
        .boolean()
        .optional()
        .describe("Return jobs with unused appointments"),
    }),
  ),
);

const jobNotesListSchema = paginationParams(
  z.object({
    id: z.number().int().describe("Job ID"),
  }),
);

const jobCanceledLogsListSchema = paginationParams(
  z.object({
    id: z.number().int().describe("Job ID"),
  }),
);

const jobCustomFieldTypesSchema = paginationParams(
  withDescribedDateFilters(
    z.object({
      ...sortParam(["Id", "CreatedOn", "ModifiedOn"]),
    }),
  ),
);

const jobSplitsListSchema = paginationParams(
  withDescribedDateFilters(
    z.object({
      ...activeFilterParam(),
      ...sortParam(["Id", "ModifiedOn", "CreatedOn"]),
      jobId: z.number().int().describe("Job ID"),
    }),
  ),
);

const jobSplitsByJobsListSchema = paginationParams(
  withDescribedDateFilters(
    z.object({
      ...activeFilterParam(),
      ...sortParam(["Id", "ModifiedOn", "CreatedOn"]),
      jobIds: z
        .string()
        .optional()
        .describe("Comma-separated job IDs to include"),
    }),
  ),
);

export function registerDispatchJobTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "dispatch_jobs_create_attachment",
    domain: "dispatch",
    operation: "write",
    description: "Attach a file to a job",
    schema: jobAttachmentCreateSchema,
    request: (input) => client.post(`/forms/v2/tenant/{tenant}/jobs/${input.id}/attachments`, {
      file: input.file,
      fileName: input.fileName,
      contentType: input.contentType,
    }),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_get_attachment",
    domain: "dispatch",
    operation: "read",
    description: "Retrieve one job-attachment resource from Forms v2 by attachment ID. Use dispatch_jobs_list_attachments to browse attachment metadata for a known job when the attachment ID is unknown.",
    schema: jobAttachmentIdSchema,
    request: (input) => client.get(`/forms/v2/tenant/{tenant}/jobs/attachment/${input.id}`),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_list_attachments",
    domain: "dispatch",
    operation: "read",
    description: "List one page of attachments for a known job, optionally filtered by creation time and sorted. Returned records identify files attached to that job.",
    schema: jobAttachmentListSchema,
    request: ({ jobId, ...query }) => client.get(
      `/forms/v2/tenant/{tenant}/jobs/${jobId}/attachments`,
      buildParams(query),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_call_reasons_list",
    domain: "dispatch",
    operation: "read",
    description: "List one page of dispatch call-reason catalog entries, filtered by active state or created and modified ranges. Use these IDs when a workflow requires a call reason.",
    schema: reasonListSchema,
    request: (input) => client.get("/tenant/{tenant}/call-reasons", buildParams(input)),
  });

  registerApiTool(registry, {
    name: "dispatch_job_cancel_reasons_list",
    domain: "dispatch",
    operation: "read",
    description: "Browse the paginated job-cancellation-reason catalog using active and date filters. Use dispatch_jobs_cancel_reasons_list instead only to look up a supplied set of known reason IDs.",
    schema: reasonListSchema,
    request: (input) => client.get("/tenant/{tenant}/job-cancel-reasons", buildParams(input)),
  });

  registerApiTool(registry, {
    name: "dispatch_job_hold_reasons_list",
    domain: "dispatch",
    operation: "read",
    description: "List one page of job-hold-reason catalog entries, filtered by active state or created and modified ranges. Returned records provide reason IDs and metadata used when placing a job on hold; they are distinct from cancellation reasons.",
    schema: reasonListSchema,
    request: (input) => client.get("/tenant/{tenant}/job-hold-reasons", buildParams(input)),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_get",
    domain: "dispatch",
    operation: "read",
    description: "Retrieve one job record by ID, optionally scoped to an external-data application. Returns the current ServiceTitan job data; use dispatch_jobs_list to search by customer, location, status, dates, or other filters.",
    schema: jobGetSchema,
    request: (input) => client.get(
      `/tenant/{tenant}/jobs/${input.id}`,
      buildParams({
        externalDataApplicationGuid: input.externalDataApplicationGuid,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_list",
    domain: "dispatch",
    operation: "read",
    description: "Search jobs by IDs, number, customer, location, project, status, appointments, equipment, tags, dates, or other supported filters. Returns one page; use dispatch_jobs_get for a known job ID.",
    schema: jobsListSchema,
    request: (input) => client.get("/tenant/{tenant}/jobs", buildParams(input)),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_equipment_get",
    domain: "dispatch",
    operation: "read",
    description: "Retrieve the installed-equipment ID collection attached to a known job as one unpaged response. Use dispatch_installed_equipment_get or list to fetch the equipment records themselves.",
    schema: jobIdSchema,
    request: (input) => client.get(`/tenant/{tenant}/jobs/${input.id}/equipment`),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_equipment_attach",
    domain: "dispatch",
    operation: "write",
    description: "Attach installed equipment to a job",
    schema: jobEquipmentBulkSchema,
    request: (input) => client.post(`/tenant/{tenant}/jobs/${input.id}/equipment`, {
      equipmentIds: input.equipmentIds,
    }),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_equipment_detach_bulk",
    domain: "dispatch",
    operation: "delete",
    description: "Detach one or more installed equipment IDs from a job. Requires confirm: true.",
    schema: jobEquipmentBulkSchema,
    request: (input) => client.deleteWithBody(
      `/tenant/{tenant}/jobs/${input.id}/equipment`,
      {
        equipmentIds: input.equipmentIds,
      },
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_equipment_detach",
    domain: "dispatch",
    operation: "delete",
    description: "Detach a single installed equipment item from a job. Requires confirm: true.",
    schema: jobEquipmentDetachSchema,
    request: (input) => client.delete(
      `/tenant/{tenant}/jobs/${input.id}/equipment/${input.equipmentId}`,
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_create",
    domain: "dispatch",
    operation: "write",
    description: "Create a job",
    schema: jobCreateSchema,
    request: (input) => client.post(
      "/tenant/{tenant}/jobs",
      optionalBody(input),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_update",
    domain: "dispatch",
    operation: "write",
    description: "Update a job",
    schema: jobUpdateSchema,
    request: ({ id, ...body }) => client.patch(
      `/tenant/{tenant}/jobs/${id}`,
      optionalBody(body),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_cancel",
    domain: "dispatch",
    operation: "write",
    description: "Cancel a job",
    schema: z.object({
      ...jobIdSchema.shape,
      reasonId: z.number().int().describe("Job cancellation reason ID"),
      memo: z.string().describe("Job cancellation memo"),
    }),
    request: (input) => client.put(`/tenant/{tenant}/jobs/${input.id}/cancel`, { reasonId: input.reasonId, memo: input.memo }),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_remove_cancellation",
    domain: "dispatch",
    operation: "write",
    description: "Remove cancellation from a job",
    schema: jobIdSchema,
    request: (input) => client.put(`/tenant/{tenant}/jobs/${input.id}/remove-cancellation`),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_hold",
    domain: "dispatch",
    operation: "write",
    description: "Put a job on hold",
    schema: jobIdSchema,
    request: (input) => client.put(`/tenant/{tenant}/jobs/${input.id}/hold`),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_complete",
    domain: "dispatch",
    operation: "write",
    description: "Complete a job",
    schema: jobIdSchema,
    request: (input) => client.put(`/tenant/{tenant}/jobs/${input.id}/complete`),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_notes_list",
    domain: "dispatch",
    operation: "read",
    description: "List one page of notes attached to a known job. Requires the job ID; this endpoint has pagination controls but no note-content filters.",
    schema: jobNotesListSchema,
    request: (input) => client.get(
      `/tenant/{tenant}/jobs/${input.id}/notes`,
      buildParams({
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_notes_create",
    domain: "dispatch",
    operation: "write",
    description: "Create a note for a job",
    schema: jobCreateNoteSchema,
    request: (input) => client.post(`/tenant/{tenant}/jobs/${input.id}/notes`, {
      text: input.text,
    }),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_cancel_reasons_list",
    domain: "dispatch",
    operation: "read",
    description: "Look up job cancellation reasons for a supplied list of known IDs. This non-paginated Jobs endpoint is distinct from dispatch_job_cancel_reasons_list, which browses and filters the reason catalog.",
    schema: jobsCancelReasonsSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/jobs/cancel-reasons",
      buildParams({ ids: input.ids }),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_history_get",
    domain: "dispatch",
    operation: "read",
    description: "Retrieve the history response for a known job ID as one unpaged audit resource. Use dispatch_jobs_get for the current job record rather than its historical changes.",
    schema: jobIdSchema,
    request: (input) => client.get(`/tenant/{tenant}/jobs/${input.id}/history`),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_messages_create",
    domain: "dispatch",
    operation: "write",
    description: "Create a message for a job",
    schema: jobCreateMessageSchema,
    request: (input) => client.post(`/tenant/{tenant}/jobs/${input.id}/messages`, {
      message: input.message,
    }),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_canceled_logs_list",
    domain: "dispatch",
    operation: "read",
    description: "List one page of cancellation log entries for a known job ID. Use this for cancellation audit details rather than the current job or cancellation-reason catalog.",
    schema: jobCanceledLogsListSchema,
    request: (input) => client.get(
      `/tenant/{tenant}/jobs/${input.id}/canceled-log`,
      buildParams({
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_booked_log_get",
    domain: "dispatch",
    operation: "read",
    description: "Retrieve booking-log details for a known job ID as one unpaged audit resource. Use dispatch_jobs_get for the current job record rather than its booking audit data.",
    schema: jobIdSchema,
    request: (input) => client.get(`/tenant/{tenant}/jobs/${input.id}/booked-log`),
  });

  registerApiTool(registry, {
    name: "dispatch_jobs_custom_field_types_list",
    domain: "dispatch",
    operation: "read",
    description: "List one page of custom-field type definitions available to jobs, with created and modified date filters. This returns field metadata, not values for one job.",
    schema: jobCustomFieldTypesSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/jobs/custom-fields",
      buildParams(input),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_job_splits_list",
    domain: "dispatch",
    operation: "read",
    description: "List one page of split records for a single required job ID, with activity and date filters. Use dispatch_job_splits_by_jobs_list to query splits across multiple jobs.",
    schema: jobSplitsListSchema,
    request: ({ jobId, ...query }) => client.get(`/tenant/{tenant}/jobs/${jobId}/splits`, buildParams(query)),
  });

  registerApiTool(registry, {
    name: "dispatch_job_splits_by_jobs_list",
    domain: "dispatch",
    operation: "read",
    description: "Search one page of job-split records across supplied job IDs, with activity and date filters. Use dispatch_job_splits_list when working with one job-scoped route.",
    schema: jobSplitsByJobsListSchema,
    request: (input) => client.get("/tenant/{tenant}/jobs/splits", buildParams(input)),
  });
}
