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

const externalDataEntrySchema = z
  .object({
    key: z.string().describe("External data key"),
    value: z.string().describe("External data value"),
  })
  .describe("External data entry");

const tagTypeIdSchema = z.object({
  id: z.number().int().describe("Tag type ID"),
});

const tagTypeCreatePayloadSchema = z.object({
  name: z.string().describe("Tag type name"),
  description: z.string().optional().describe("Tag type description"),
  active: z.boolean().optional().describe("Whether the tag type is active"),
  color: z.string().optional().describe("Tag type color value"),
  displayOrder: z.number().int().optional().describe("Display order for this tag type"),
  externalData: z
    .array(externalDataEntrySchema)
    .optional()
    .describe("External data entries"),
});

const tagTypeUpdatePayloadSchema = tagTypeCreatePayloadSchema.partial();

const tagTypeCreateSchema = z.object({
  body: tagTypeCreatePayloadSchema.describe("Tag type create payload"),
});

const tagTypeUpdateSchema = tagTypeIdSchema.extend({
  body: tagTypeUpdatePayloadSchema.describe("Tag type update payload"),
});

const tagTypeListSchema = dateFilterParams(
  paginationParams(
    z.object({
      ...activeFilterParam(),
      ...sortParam(["Id", "ModifiedOn", "CreatedOn"]),
    }),
  ),
);

const tagTypeExportSchema = z.object({
  from: z
    .string()
    .optional()
    .describe("Continuation token from previous response or custom start date"),
  includeRecentChanges: z
    .boolean()
    .optional()
    .describe("Prioritize recent changes in the export stream"),
});

export function registerTagTypeTools(client: ServiceTitanClient, registry: ToolRegistrar): void {
  registerApiTool(registry, {
    name: "settings_tag_types_get",
    domain: "settings",
    operation: "read",
    description: "Get a tag type by ID",
    schema: tagTypeIdSchema,
    request: ({ id }) => client.get(`/tenant/{tenant}/tag-types/${id}`),
  });

  registerApiTool(registry, {
    name: "settings_tag_types_list",
    domain: "settings",
    operation: "read",
    description: "List one requested page of tag types with active-state, date, and sort controls. Use the export feed for incremental synchronization; this endpoint is for paginated browsing.",
    schema: tagTypeListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/tag-types",
      buildParams({
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        active: input.active,
        createdBefore: input.createdBefore,
        createdOnOrAfter: input.createdOnOrAfter,
        modifiedBefore: input.modifiedBefore,
        modifiedOnOrAfter: input.modifiedOnOrAfter,
        sort: input.sort,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "settings_tag_types_create",
    domain: "settings",
    operation: "write",
    description: "Create a tag type",
    schema: tagTypeCreateSchema,
    request: (input) => client.post("/tenant/{tenant}/tag-types", buildParams(input.body)),
  });

  registerApiTool(registry, {
    name: "settings_tag_types_update",
    domain: "settings",
    operation: "write",
    description: "Update a tag type",
    schema: tagTypeUpdateSchema,
    request: ({ id, body }) => client.patch(`/tenant/{tenant}/tag-types/${id}`, buildParams(body)),
  });

  registerApiTool(registry, {
    name: "settings_tag_types_delete",
    domain: "settings",
    operation: "delete",
    description: "Delete a tag type",
    schema: tagTypeIdSchema,
    request: async ({ id }) => {
      await client.delete(`/tenant/{tenant}/tag-types/${id}`);
      return { success: true, message: "Tag type deleted" };
    },
  });

  registerApiTool(registry, {
    name: "settings_tag_types_export",
    domain: "settings",
    operation: "read",
    description: "Read the incremental tag-type export feed for Settings workflows. This is the same feed as export_tag_types; use whichever name is available and do not fetch both. Continue immediately with continueFrom while hasMore is true; when false, retain it and wait before polling again. includeRecentChanges may repeat records.",
    schema: tagTypeExportSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/export/tag-types",
      buildParams({
        from: input.from,
        includeRecentChanges: input.includeRecentChanges,
      }),
    ),
  });
}
