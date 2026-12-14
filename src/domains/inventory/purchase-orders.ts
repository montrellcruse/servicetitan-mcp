import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { officialRequestSchema } from "../../contracts/index.js";
import { buildParams, dateFilterParams, paginationParams, sortParam } from "../../utils.js";
const purchaseOrderStatusEnum = z.enum([
  "Pending",
  "Sent",
  "PartiallyReceived",
  "Received",
  "Exported",
  "Canceled",
]);

const purchaseOrderRequestStatusEnum = z.enum([
  "PendingApproval",
  "Approved",
  "Rejected",
]);

const purchaseOrderPayloadSchema = officialRequestSchema("PurchaseOrders_Create") as z.AnyZodObject;

const purchaseOrderIdSchema = z.object({
  id: z.number().int().describe("Purchase order ID"),
});

const purchaseOrderUpdateSchema = (officialRequestSchema("PurchaseOrders_Update") as z.AnyZodObject).extend({
  id: z.number().int().describe("Purchase order ID"),
});

const purchaseOrderCancelSchema = (officialRequestSchema("PurchaseOrders_Cancel") as z.AnyZodObject).extend({
  id: z.number().int().describe("Purchase order ID"),
});
const purchaseOrderRejectSchema = (officialRequestSchema("PurchaseOrders_RejectRequest") as z.AnyZodObject).extend({
  id: z.number().int().describe("Purchase order request ID"),
});

const purchaseOrderListSchema = dateFilterParams(
  paginationParams(
    z
      .object({
        ids: z
          .string()
          .optional()
          .describe("Comma-separated purchase order IDs (maximum 50)"),
        status: purchaseOrderStatusEnum.optional().describe("Filter by purchase order status"),
        number: z.string().optional().describe("Filter by purchase order number"),
        jobId: z.number().int().optional().describe("Filter by job ID"),
        jobIds: z.string().optional().describe("Comma-separated job IDs"),
        technicianId: z.number().int().optional().describe("Filter by technician ID"),
        projectId: z.number().int().optional().describe("Filter by project ID"),
        dateOnOrAfter: z
          .string()
          .optional()
          .describe("Filter by purchase order date on or after this value"),
        dateBefore: z
          .string()
          .optional()
          .describe("Filter by purchase order date before this value"),
        sentOnOrAfter: z
          .string()
          .optional()
          .describe("Filter by sent-on date on or after this value"),
        sentBefore: z
          .string()
          .optional()
          .describe("Filter by sent-on date before this value"),
      })
      .extend(sortParam(["Id", "ModifiedOn", "CreatedOn"])),
  ),
);

const purchaseOrderRequestsListSchema = dateFilterParams(
  paginationParams(
    z
      .object({
        ids: z
          .string()
          .optional()
          .describe("Comma-separated purchase order request IDs (maximum 50)"),
        requestStatus: purchaseOrderRequestStatusEnum
          .optional()
          .describe("Filter by purchase order request status"),
        requestNumber: z
          .string()
          .optional()
          .describe("Filter by purchase order request number"),
        jobId: z.number().int().optional().describe("Filter by job ID"),
        jobIds: z.string().optional().describe("Comma-separated job IDs"),
        technicianId: z.number().int().optional().describe("Filter by technician ID"),
        projectId: z.number().int().optional().describe("Filter by project ID"),
        dateOnOrAfter: z
          .string()
          .optional()
          .describe("Filter by request date on or after this value"),
        dateBefore: z
          .string()
          .optional()
          .describe("Filter by request date before this value"),
      })
      .extend(sortParam(["Id", "ModifiedOn", "CreatedOn"])),
  ),
);

const purchaseOrderRequestActionSchema = z.object({
  id: z.number().int().describe("Purchase order request ID"),
});

export function registerPurchaseOrderTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
) {
  registerApiTool(registry, {
    name: "inventory_purchase_orders_create",
    domain: "inventory",
    operation: "write",
    description: "Create a purchase order",
    schema: purchaseOrderPayloadSchema,
    request: (input) => client.post(
      "/tenant/{tenant}/purchase-orders",
      input,
    ),
  });

  registerApiTool(registry, {
    name: "inventory_purchase_orders_get",
    domain: "inventory",
    operation: "read",
    description: "Retrieve a purchase order by its ServiceTitan ID. Returns the single upstream record without pagination; use inventory_purchase_orders_list to search when the ID is unknown.",
    schema: purchaseOrderIdSchema,
    request: ({ id }) => client.get(`/tenant/{tenant}/purchase-orders/${id}`),
  });

  registerApiTool(registry, {
    name: "inventory_purchase_orders_list",
    domain: "inventory",
    operation: "read",
    description: "List one requested page of issued purchase orders using IDs, number, status, technician, job, project, and order or sent-date filters. Use inventory_purchase_orders_get for one known order and inventory_purchase_orders_requests_list for requests that precede issued orders.",
    schema: purchaseOrderListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/purchase-orders",
      buildParams({
        ids: input.ids,
        status: input.status,
        number: input.number,
        jobId: input.jobId,
        jobIds: input.jobIds,
        technicianId: input.technicianId,
        projectId: input.projectId,
        createdOnOrAfter: input.createdOnOrAfter,
        createdBefore: input.createdBefore,
        modifiedOnOrAfter: input.modifiedOnOrAfter,
        modifiedBefore: input.modifiedBefore,
        dateOnOrAfter: input.dateOnOrAfter,
        dateBefore: input.dateBefore,
        sentOnOrAfter: input.sentOnOrAfter,
        sentBefore: input.sentBefore,
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        sort: input.sort,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "inventory_purchase_orders_requests_list",
    domain: "inventory",
    operation: "read",
    description: "Search purchase-order requests with the exposed identifiers, status, date, technician, job, and paging filters. These are requests that may precede a purchase order; use inventory_purchase_orders_list for issued purchase orders.",
    schema: purchaseOrderRequestsListSchema,
    request: (input) => client.get(
      "/tenant/{tenant}/purchase-orders/requests",
      buildParams({
        ids: input.ids,
        requestStatus: input.requestStatus,
        requestNumber: input.requestNumber,
        jobId: input.jobId,
        jobIds: input.jobIds,
        technicianId: input.technicianId,
        projectId: input.projectId,
        createdOnOrAfter: input.createdOnOrAfter,
        createdBefore: input.createdBefore,
        modifiedOnOrAfter: input.modifiedOnOrAfter,
        modifiedBefore: input.modifiedBefore,
        dateOnOrAfter: input.dateOnOrAfter,
        dateBefore: input.dateBefore,
        page: input.page,
        pageSize: input.pageSize,
        includeTotal: input.includeTotal,
        sort: input.sort,
      }),
    ),
  });

  registerApiTool(registry, {
    name: "inventory_purchase_orders_update",
    domain: "inventory",
    operation: "write",
    description: "Update a purchase order",
    schema: purchaseOrderUpdateSchema,
    request: ({ id, ...payload }) => client.patch(
      `/tenant/{tenant}/purchase-orders/${id}`,
      payload,
    ),
  });

  registerApiTool(registry, {
    name: "inventory_purchase_orders_cancel",
    domain: "inventory",
    operation: "write",
    description: "Cancel a purchase order",
    schema: purchaseOrderCancelSchema,
    request: ({ id, ...payload }) => client.patch(`/tenant/{tenant}/purchase-orders/${id}/cancellation`, payload),
  });

  registerApiTool(registry, {
    name: "inventory_purchase_orders_approve_request",
    domain: "inventory",
    operation: "write",
    description: "Approve a purchase order request",
    schema: purchaseOrderRequestActionSchema,
    request: ({ id }) => client.patch(
      `/tenant/{tenant}/purchase-orders/requests/${id}/approve`,
    ),
  });

  registerApiTool(registry, {
    name: "inventory_purchase_orders_reject_request",
    domain: "inventory",
    operation: "write",
    description: "Reject a purchase order request",
    schema: purchaseOrderRejectSchema,
    request: ({ id, ...payload }) => client.patch(
      `/tenant/{tenant}/purchase-orders/requests/${id}/reject`,
      payload,
    ),
  });
}
