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
import { estimateItemRequestSchema, normalizeEstimateItemRequest } from "./item-request.js";

const estimateItemSchema = estimateItemRequestSchema;

const externalLinkSchema = z.object({
  name: z.string().optional().describe("External link label"),
  url: z.string().optional().describe("External link URL"),
});

const estimateInputSchema = z.object({
  jobId: z.number().int().optional().describe("Job ID associated with the estimate"),
  projectId: z
    .number()
    .int()
    .optional()
    .describe("Project ID associated with the estimate"),
  locationId: z
    .number()
    .int()
    .optional()
    .describe("Location ID associated with the estimate"),
  customerId: z
    .number()
    .int()
    .optional()
    .describe("Customer ID associated with the estimate"),
  name: z.string().optional().describe("Human-readable estimate name"),
  jobNumber: z.string().optional().describe("Job number for estimate matching"),
  statusValue: z
    .number()
    .int()
    .optional()
    .describe("Estimate status numeric value"),
  summary: z.string().optional().describe("Short summary of the estimate"),
  soldOn: z.string().optional().describe("Date/time when the estimate was sold"),
  soldBy: z.number().int().optional().describe("User ID who sold the estimate"),
  active: z.boolean().optional().describe("Whether the estimate is active"),
  items: z
    .array(estimateItemSchema)
    .optional()
    .describe("Estimate line items to include"),
  externalLinks: z
    .array(externalLinkSchema)
    .optional()
    .describe("External links attached to the estimate"),
  subtotal: z.number().optional().describe("Subtotal amount before taxes"),
  tax: z.number().optional().describe("Tax amount for the estimate"),
  businessUnitId: z
    .number()
    .int()
    .optional()
    .describe("Business unit ID that owns the estimate"),
});

const estimateGetSchema = z.object({
  id: z.number().int().describe("Estimate ID"),
});

const estimateListSchema = dateFilterParams(
  paginationParams(
    z
      .object({
        jobId: z.number().int().optional().describe("Filter by job ID"),
        projectId: z.number().int().optional().describe("Filter by project ID"),
        jobNumber: z.string().optional().describe("Filter by job number"),
        totalGreater: z
          .number()
          .optional()
          .describe("Filter estimates with totals greater than this amount"),
        totalLess: z
          .number()
          .optional()
          .describe("Filter estimates with totals less than this amount"),
        soldById: z
          .number()
          .int()
          .optional()
          .describe("Filter by seller user ID"),
        soldByEmployeeId: z
          .number()
          .int()
          .optional()
          .describe("Filter by seller employee ID"),
        ids: z
          .string()
          .optional()
          .describe("Comma-separated estimate IDs (maximum 50)"),
        soldAfter: z
          .string()
          .datetime()
          .optional()
          .describe("Return estimates sold on or after this date/time (UTC)"),
        soldBefore: z
          .string()
          .datetime()
          .optional()
          .describe("Return estimates sold before this date/time (UTC)"),
        status: z.string().optional().describe("Filter by estimate status"),
        orderBy: z
          .string()
          .optional()
          .describe("Legacy order by field accepted by ServiceTitan API"),
        orderByDirection: z
          .string()
          .optional()
          .describe("Legacy order direction accepted by ServiceTitan API"),
        locationId: z
          .number()
          .int()
          .optional()
          .describe("Filter by location ID"),
      })
      .extend(activeFilterParam())
      .extend(sortParam(["Id", "CreatedOn", "ModifiedOn", "SoldOn", "Total"])),
  ),
);

const estimateCreateSchema = estimateInputSchema;

const estimateUpdateSchema = estimateInputSchema.extend({
  id: z.number().int().describe("Estimate ID"),
});

const estimateActionSchema = z.object({
  id: z.number().int().describe("Estimate ID"),
});
const estimateSellSchema = estimateActionSchema.extend({
  soldBy: z.number().int().describe("ID of the employee who sold the estimate"),
});

const estimateExportSchema = z.object({
  from: z
    .string()
    .optional()
    .describe("Continuation token or custom date to begin export"),
  includeRecentChanges: z
    .boolean()
    .optional()
    .describe("Include recent changes (may include duplicates)"),
});

export function registerEstimateTools(client: ServiceTitanClient, registry: ToolRegistrar) {
  registerApiTool(registry, {
    name: "estimates_get",
    domain: "estimates",
    operation: "read",
    description: "Retrieve a single estimate by its ServiceTitan ID. Returns the single upstream record without pagination; use estimates_list to search when the ID is unknown.",
    schema: estimateGetSchema,
    request: ({ id }) => client.get(`/tenant/{tenant}/estimates/${id}`),
  });

  registerApiTool(registry, {
    name: "estimates_list",
    domain: "estimates",
    operation: "read",
    description: "Search one requested page of estimates by job, project, location, status, dates, salesperson, or total amount. Use estimates_get for one known estimate; use estimates_export_estimates for incremental synchronization.",
    schema: estimateListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/estimates",
      buildParams({
        jobId: input.jobId,
        projectId: input.projectId,
        jobNumber: input.jobNumber,
        totalGreater: input.totalGreater,
        totalLess: input.totalLess,
        soldById: input.soldById,
        soldByEmployeeId: input.soldByEmployeeId,
        ids: input.ids,
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        soldAfter: input.soldAfter,
        soldBefore: input.soldBefore,
        status: input.status,
        active: input.active,
        orderBy: input.orderBy,
        orderByDirection: input.orderByDirection,
        createdBefore: input.createdBefore,
        createdOnOrAfter: input.createdOnOrAfter,
        modifiedBefore: input.modifiedBefore,
        modifiedOnOrAfter: input.modifiedOnOrAfter,
        locationId: input.locationId,
        sort: input.sort,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "estimates_create",
    domain: "estimates",
    operation: "write",
    description: "Create a new estimate",
    schema: estimateCreateSchema,
    request: ({ statusValue, items, ...rest }) => {
      const payload = buildParams({
        ...rest,
        items: items?.map(normalizeEstimateItemRequest),
        status: statusValue === undefined ? undefined : { value: statusValue },
      });
      return client.post("/tenant/{tenant}/estimates", payload);
    },
  });

  registerApiTool(registry, {
    name: "estimates_update",
    domain: "estimates",
    operation: "write",
    description: "Update an existing estimate",
    schema: estimateUpdateSchema,
    request: ({ id, statusValue, items, ...rest }) => {
      const payload = buildParams({
        ...rest,
        items: items?.map(normalizeEstimateItemRequest),
        status: statusValue === undefined ? undefined : { value: statusValue },
      });
      return client.put(`/tenant/{tenant}/estimates/${id}`, payload);
    },
  });

  registerApiTool(registry, {
    name: "estimates_sell",
    domain: "estimates",
    operation: "write",
    description: "Mark an estimate as sold",
    schema: estimateSellSchema,
    request: ({ id, soldBy }) => client.put(`/tenant/{tenant}/estimates/${id}/sell`, { soldBy }),
  });

  registerApiTool(registry, {
    name: "estimates_unsell",
    domain: "estimates",
    operation: "write",
    description: "Revert an estimate from sold status",
    schema: estimateActionSchema,
    request: ({ id }) => client.put(`/tenant/{tenant}/estimates/${id}/unsell`),
  });

  registerApiTool(registry, {
    name: "estimates_dismiss",
    domain: "estimates",
    operation: "write",
    description: "Dismiss an estimate",
    schema: estimateActionSchema,
    request: ({ id }) => client.put(`/tenant/{tenant}/estimates/${id}/dismiss`),
  });

  registerApiTool(registry, {
    name: "estimates_export_estimates",
    domain: "estimates",
    operation: "read",
    description: "Read the incremental estimate export feed for synchronization. Supply from as the change-window start and continue with the response continuation token when present; use estimates_list for interactive filtered browsing and estimates_get for a known ID.",
    schema: estimateExportSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/estimates/export",
      buildParams({
        from: input.from,
        includeRecentChanges: input.includeRecentChanges,
      }),
    ),
  });
}
