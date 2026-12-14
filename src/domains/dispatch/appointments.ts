import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { officialRequestSchema } from "../../contracts/index.js";
import {
  buildParams,
  dateFilterParams,
  paginationParams,
  sortParam,
  optionalBody,
} from "../../utils.js";

const appointmentStatusSchema = z.enum([
  "Scheduled",
  "Dispatched",
  "Working",
  "Hold",
  "Done",
  "Canceled",
]);

function withDescribedDateFilters<T extends z.ZodRawShape>(schema: z.ZodObject<T>) {
  return dateFilterParams(schema).extend({
    createdBefore: z
      .string()
      .datetime()
      .optional()
      .describe("Return appointments created before this UTC timestamp"),
    createdOnOrAfter: z
      .string()
      .datetime()
      .optional()
      .describe("Return appointments created on or after this UTC timestamp"),
    modifiedBefore: z
      .string()
      .datetime()
      .optional()
      .describe("Return appointments modified before this UTC timestamp"),
    modifiedOnOrAfter: z
      .string()
      .datetime()
      .optional()
      .describe("Return appointments modified on or after this UTC timestamp"),
  });
}
const appointmentListSchema = paginationParams(
  withDescribedDateFilters(
    z.object({
      ...sortParam(["Id", "ModifiedOn", "CreatedOn"]),
      ids: z
        .string()
        .optional()
        .describe("Comma-separated appointment IDs (maximum 50)"),
      jobId: z.number().int().optional().describe("Filter by job ID"),
      projectId: z.number().int().optional().describe("Filter by project ID"),
      number: z.string().optional().describe("Filter by appointment number"),
      status: appointmentStatusSchema
        .optional()
        .describe("Filter by appointment status"),
      startsOnOrAfter: z
        .string()
        .datetime()
        .optional()
        .describe("Return appointments starting on or after this UTC timestamp"),
      startsBefore: z
        .string()
        .datetime()
        .optional()
        .describe("Return appointments starting before this UTC timestamp"),
      technicianId: z
        .number()
        .int()
        .optional()
        .describe("Filter by assigned technician ID"),
      customerId: z.number().int().optional().describe("Filter by customer ID"),
      unused: z.boolean().optional().describe("Return unused appointments only"),
    }),
  ),
);

const appointmentSummarySchema = z.object({
  id: z.number().int().describe("Appointment ID"),
  notes: z.string().describe("Appointment summary notes"),
  technicianId: z.number().int().describe("Technician ID for the summary"),
});
const appointmentCreateSchema = officialRequestSchema("Appointments_Add") as z.ZodObject<z.ZodRawShape>;

export function registerDispatchAppointmentTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "dispatch_appointments_get",
    domain: "dispatch",
    operation: "read",
    description: "Retrieve one appointment record by ID, including its dispatch and scheduling data. Use dispatch_appointments_list to search by job, customer, technician, status, start time, or other filters.",
    schema: {
      id: z.number().int().describe("Appointment ID"),
    },
    request: ({ id }) => client.get(`/tenant/{tenant}/appointments/${id}`),
  });

  registerApiTool(registry, {
    name: "dispatch_appointments_delete",
    domain: "dispatch",
    operation: "delete",
    description: "Delete an appointment by ID",
    schema: {
      id: z.number().int().describe("Appointment ID"),
    },
    request: ({ id }) => client.delete(`/tenant/{tenant}/appointments/${id}`),
  });

  registerApiTool(registry, {
    name: "dispatch_appointments_list",
    domain: "dispatch",
    operation: "read",
    description: "Search appointments by IDs, job, project, customer, technician, status, start range, or created and modified ranges. Returns one page; use dispatch_appointments_get for a known ID.",
    schema: appointmentListSchema.shape,
    request: (input) => client.get("/tenant/{tenant}/appointments", buildParams(input)),
  });

  registerApiTool(registry, {
    name: "dispatch_appointments_create",
    domain: "dispatch",
    operation: "write",
    description: "Create an appointment",
    schema: appointmentCreateSchema,
    request: (input) => client.post("/tenant/{tenant}/appointments", buildParams(input)),
  });

  registerApiTool(registry, {
    name: "dispatch_appointments_reschedule",
    domain: "dispatch",
    operation: "write",
    description: "Reschedule an appointment",
    schema: {
      id: z.number().int().describe("Appointment ID"),
      start: z.string().optional().describe("Updated appointment start time"),
      end: z.string().optional().describe("Updated appointment end time"),
      arrivalWindowStart: z
        .string()
        .optional()
        .describe("Updated arrival window start time"),
      arrivalWindowEnd: z
        .string()
        .optional()
        .describe("Updated arrival window end time"),
      specialInstructions: z
        .string()
        .optional()
        .describe("Updated special instructions"),
    },
    request: ({ id, ...body }) => client.patch(
      `/tenant/{tenant}/appointments/${id}/reschedule`,
      optionalBody(body),
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_appointments_set_summary",
    domain: "dispatch",
    operation: "write",
    description: "Set an appointment summary. Private preview: only works for accounts with the ST feature enabled.",
    schema: appointmentSummarySchema,
    request: (input) => client.post(`/tenant/{tenant}/appointments/${input.id}/summaries`, {
      notes: input.notes,
      technicianId: input.technicianId,
    }),
  });

  registerApiTool(registry, {
    name: "dispatch_appointments_hold",
    domain: "dispatch",
    operation: "write",
    description: "Put an appointment on hold",
    schema: {
      id: z.number().int().describe("Appointment ID"),
      reasonId: z.number().int().describe("Hold reason ID"),
      memo: z.string().describe("Reason the appointment is being put on hold"),
    },
    request: ({ id, reasonId, memo }) => client.put(`/tenant/{tenant}/appointments/${id}/hold`, { reasonId, memo }),
  });

  registerApiTool(registry, {
    name: "dispatch_appointments_unhold",
    domain: "dispatch",
    operation: "delete",
    description: "Remove hold from an appointment",
    schema: {
      id: z.number().int().describe("Appointment ID"),
    },
    request: ({ id }) => client.delete(`/tenant/{tenant}/appointments/${id}/hold`),
  });

  registerApiTool(registry, {
    name: "dispatch_appointments_update_special_instructions",
    domain: "dispatch",
    operation: "write",
    description: "Update appointment special instructions",
    schema: {
      id: z.number().int().describe("Appointment ID"),
      specialInstructions: z
        .string()
        .describe("Special instructions to store on the appointment"),
    },
    request: ({ id, specialInstructions }) => client.put(
      `/tenant/{tenant}/appointments/${id}/special-instructions`,
      { specialInstructions },
    ),
  });

  registerApiTool(registry, {
    name: "dispatch_appointments_confirm",
    domain: "dispatch",
    operation: "write",
    description: "Confirm an appointment",
    schema: {
      id: z.number().int().describe("Appointment ID"),
    },
    request: ({ id }) => client.put(`/tenant/{tenant}/appointments/${id}/confirmation`),
  });

  registerApiTool(registry, {
    name: "dispatch_appointments_unconfirm",
    domain: "dispatch",
    operation: "delete",
    description: "Remove appointment confirmation",
    schema: {
      id: z.number().int().describe("Appointment ID"),
    },
    request: ({ id }) => client.delete(`/tenant/{tenant}/appointments/${id}/confirmation`),
  });
}
