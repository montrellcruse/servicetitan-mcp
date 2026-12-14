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

const externalDataEntrySchema = z.object({
  key: z.string().optional().describe("External data key"),
  value: z.string().optional().describe("External data value"),
});

const customFieldValueSchema = z.object({
  typeId: z.number().int().optional().describe("Custom field type ID"),
  name: z.string().optional().describe("Custom field name"),
  value: z.string().optional().describe("Custom field value"),
});

const projectWritePayloadSchema = z.object({
  number: z.string().optional().describe("Project number"),
  name: z.string().optional().describe("Project name"),
  summary: z.string().optional().describe("Project summary"),
  status: z.string().optional().describe("Project status label"),
  statusId: z.number().int().optional().describe("Project status ID"),
  subStatus: z.string().optional().describe("Project sub-status label"),
  subStatusId: z.number().int().optional().describe("Project sub-status ID"),
  customerId: z.number().int().optional().describe("Customer ID"),
  locationId: z.number().int().optional().describe("Location ID"),
  projectTypeId: z.number().int().optional().describe("Project type ID"),
  projectManagerIds: z
    .array(z.number().int())
    .optional()
    .describe("Assigned project manager IDs"),
  businessUnitIds: z.array(z.number().int()).optional().describe("Assigned business unit IDs"),
  startDate: z.string().optional().describe("Project start date/time in RFC3339 format"),
  targetCompletionDate: z
    .string()
    .optional()
    .describe("Target completion date/time in RFC3339 format"),
  actualCompletionDate: z
    .string()
    .optional()
    .describe("Actual completion date/time in RFC3339 format"),
  customFields: z
    .array(customFieldValueSchema)
    .optional()
    .describe("Custom field values for the project"),
  externalData: z
    .array(externalDataEntrySchema)
    .optional()
    .describe("External data entries"),
  jobIds: z.array(z.number().int()).optional().describe("Associated job IDs"),
});

const projectIdSchema = z.object({
  id: z.number().int().describe("Project ID"),
});

const projectUpdateSchema = projectIdSchema.extend(projectWritePayloadSchema.shape);

const projectCreateNoteSchema = projectIdSchema.extend({
  text: z.string().describe("Project note text"),
  isPinned: z.boolean().optional().describe("Whether the note is pinned"),
});

const projectCreateMessageSchema = projectIdSchema.extend({
  message: z.string().describe("Project message content"),
});

const projectAttachJobSchema = projectIdSchema.extend({
  jobId: z.number().int().describe("Job ID to attach"),
});

const projectDetachJobSchema = z.object({
  jobId: z.number().int().describe("Job ID to detach"),
});

const projectTypesListSchema = paginationParams(z.object({}));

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

const projectCustomFieldTypesListSchema = paginationParams(
  withDescribedDateFilters(
    z.object({
      ...sortParam(["Id", "ModifiedOn", "CreatedOn"]),
    }),
  ),
);

const projectsListSchema = paginationParams(
  withDescribedDateFilters(
    z.object({
      ...sortParam(["Id", "ModifiedOn", "CreatedOn", "Name", "TargetCompletionDate"]),
      ids: z.string().optional().describe("Comma-separated project IDs (maximum 50)"),
      customerId: z.number().int().optional().describe("Filter by customer ID"),
      locationId: z.number().int().optional().describe("Filter by location ID"),
      projectTypeId: z.number().int().optional().describe("Filter by project type ID"),
      invoiceId: z.number().int().optional().describe("Filter by invoice ID"),
      technicianId: z.number().int().optional().describe("Filter by technician ID"),
      jobId: z.number().int().optional().describe("Filter by job ID"),
      appointmentId: z.number().int().optional().describe("Filter by appointment ID"),
      projectManagerIds: z
        .string()
        .optional()
        .describe("Comma-separated manager IDs"),
      businessUnitIds: z
        .string()
        .optional()
        .describe("Comma-separated business unit IDs"),
      startsBefore: z
        .string()
        .datetime()
        .optional()
        .describe("Return projects starting before this UTC timestamp"),
      startsOnOrAfter: z
        .string()
        .datetime()
        .optional()
        .describe("Return projects starting on or after this UTC timestamp"),
      completedBefore: z
        .string()
        .datetime()
        .optional()
        .describe("Return completed projects before this UTC timestamp"),
      completedOnOrAfter: z
        .string()
        .datetime()
        .optional()
        .describe("Return completed projects on or after this UTC timestamp"),
      targetCompletionDateBefore: z
        .string()
        .datetime()
        .optional()
        .describe("Return projects with target completion before this UTC timestamp"),
      targetCompletionDateOnOrAfter: z
        .string()
        .datetime()
        .optional()
        .describe("Return projects with target completion on or after this UTC timestamp"),
      status: z.string().optional().describe("Project status filter"),
      externalDataApplicationGuid: z
        .string()
        .uuid()
        .optional()
        .describe("External data application GUID"),
      externalDataKey: z.string().optional().describe("External data key"),
      externalDataValues: z
        .string()
        .optional()
        .describe("External data values (comma-separated)"),
    }),
  ),
);

const projectNotesListSchema = paginationParams(
  z.object({
    id: z.number().int().describe("Project ID"),
  }),
);

const projectStatusesListSchema = paginationParams(
  withDescribedDateFilters(
    z.object({
      ...sortParam(["Id", "Name", "Order", "ModifiedOn", "CreatedOn"]),
      name: z.string().optional().describe("Filter by project status name"),
      ids: z.string().optional().describe("Comma-separated status IDs (maximum 50)"),
    }),
  ),
);

const projectSubStatusesListSchema = paginationParams(
  withDescribedDateFilters(
    z.object({
      ...activeFilterParam(),
      ...sortParam(["Id", "Name", "Order", "StatusId", "ModifiedOn", "CreatedOn"]),
      name: z.string().optional().describe("Filter by project sub-status name"),
      statusId: z.number().int().optional().describe("Filter by parent project status ID"),
      ids: z.string().optional().describe("Comma-separated sub-status IDs (maximum 50)"),
    }),
  ),
);

const projectEntityGetSchema = z.object({
  id: z.number().int().describe("Entity ID"),
});

const projectsGetSchema = projectIdSchema.extend({
  externalDataApplicationGuid: z
    .string()
    .uuid()
    .optional()
    .describe("External data application GUID"),
});

export function registerDispatchProjectTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "dispatch_projects_get",
    domain: "dispatch",
    operation: "read",
    description: "Retrieve one project record by ID, optionally scoped to an external-data application. Returns the current project data; use dispatch_projects_list to search by customer, location, status, dates, or linked work.",
    schema: projectsGetSchema,
    request: (input) => client.get(
      `/tenant/{tenant}/projects/${input.id}`,
      buildParams({
        externalDataApplicationGuid: input.externalDataApplicationGuid,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_projects_list",
    domain: "dispatch",
    operation: "read",
    description: "Search projects by IDs, customer, location, status, type, manager, dates, or linked jobs, appointments, and invoices. Returns one page; use dispatch_projects_get for a known ID.",
    schema: projectsListSchema,
    request: (input) => client.get("/tenant/{tenant}/projects", buildParams(input)),
  });

  registerApiTool(registry, {
    name: "dispatch_projects_create",
    domain: "dispatch",
    operation: "write",
    description: "Create a project",
    schema: projectWritePayloadSchema,
    request: (input) => client.post(
      "/tenant/{tenant}/projects",
      optionalBody(input),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_projects_update",
    domain: "dispatch",
    operation: "write",
    description: "Update a project",
    schema: projectUpdateSchema,
    request: ({ id, ...body }) => client.patch(
      `/tenant/{tenant}/projects/${id}`,
      optionalBody(body),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_projects_delete",
    domain: "dispatch",
    operation: "delete",
    description: "Delete a project",
    schema: projectIdSchema,
    request: ({ id }) => client.delete(`/tenant/{tenant}/projects/${id}`),
  });

  registerApiTool(registry, {
    name: "dispatch_projects_attach_job",
    domain: "dispatch",
    operation: "write",
    description: "Attach a job to a project",
    schema: projectAttachJobSchema,
    request: (input) => client.post(
      `/tenant/{tenant}/projects/${input.id}/attach-job/${input.jobId}`,
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_projects_detach_job",
    domain: "dispatch",
    operation: "write",
    description: "Detach a job from a project",
    schema: projectDetachJobSchema,
    request: (input) => client.post(`/tenant/{tenant}/projects/detach-job/${input.jobId}`),
  });

  registerApiTool(registry, {
    name: "dispatch_projects_notes_list",
    domain: "dispatch",
    operation: "read",
    description: "List one page of notes attached to a known project. Requires the project ID; use dispatch_projects_get for the project record itself.",
    schema: projectNotesListSchema,
    request: (input) => client.get(
      `/tenant/{tenant}/projects/${input.id}/notes`,
      buildParams({
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_projects_notes_create",
    domain: "dispatch",
    operation: "write",
    description: "Create a note for a project",
    schema: projectCreateNoteSchema,
    request: (input) => client.post(`/tenant/{tenant}/projects/${input.id}/notes`, {
      text: input.text,
      isPinned: input.isPinned,
    }),
  });

  registerApiTool(registry, {
    name: "dispatch_projects_messages_create",
    domain: "dispatch",
    operation: "write",
    description: "Create a message for a project",
    schema: projectCreateMessageSchema,
    request: (input) => client.post(`/tenant/{tenant}/projects/${input.id}/messages`, {
      message: input.message,
    }),
  });

  registerApiTool(registry, {
    name: "dispatch_projects_custom_field_types_list",
    domain: "dispatch",
    operation: "read",
    description: "List one page of custom-field type definitions available to projects, with created and modified date filters. This returns field metadata, not values for one project.",
    schema: projectCustomFieldTypesListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/projects/custom-fields",
      buildParams(input),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_project_types_get",
    domain: "dispatch",
    operation: "read",
    description: "Retrieve one project-type definition by ID, including its configured type metadata. Use dispatch_project_types_list to browse the paginated type catalog when the ID is unknown.",
    schema: projectEntityGetSchema,
    request: (input) => client.get(`/tenant/{tenant}/project-types/${input.id}`),
  });

  registerApiTool(registry, {
    name: "dispatch_project_types_list",
    domain: "dispatch",
    operation: "read",
    description: "List one page of project-type definitions. Use dispatch_project_types_get when a project-type ID is already known.",
    schema: projectTypesListSchema,
    request: (input) => client.get("/tenant/{tenant}/project-types", buildParams(input)),
  });

  registerApiTool(registry, {
    name: "dispatch_project_statuses_get",
    domain: "dispatch",
    operation: "read",
    description: "Retrieve one project-status definition by ID, including its configured status metadata. Use dispatch_project_statuses_list to search the catalog and the sub-status list for finer classifications.",
    schema: projectEntityGetSchema,
    request: (input) => client.get(`/tenant/{tenant}/project-statuses/${input.id}`),
  });

  registerApiTool(registry, {
    name: "dispatch_project_statuses_list",
    domain: "dispatch",
    operation: "read",
    description: "Search one page of project-status definitions by IDs, name, or created and modified ranges. Use the returned status IDs to classify projects, and dispatch_project_sub_statuses_list to find their finer-grained sub-statuses.",
    schema: projectStatusesListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/project-statuses",
      buildParams(input),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_project_sub_statuses_get",
    domain: "dispatch",
    operation: "read",
    description: "Retrieve one project sub-status definition by ID, including its parent-status metadata. Use dispatch_project_sub_statuses_list to search by parent status, name, IDs, active state, or dates.",
    schema: projectEntityGetSchema,
    request: (input) => client.get(`/tenant/{tenant}/project-substatuses/${input.id}`),
  });

  registerApiTool(registry, {
    name: "dispatch_project_sub_statuses_list",
    domain: "dispatch",
    operation: "read",
    description: "Search one page of project sub-status definitions by parent status, IDs, name, active state, or date ranges. Returned records refine a project's status; use dispatch_project_statuses_list for the parent status catalog.",
    schema: projectSubStatusesListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/project-substatuses",
      buildParams(input),
    ),
  });
}
