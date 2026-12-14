import { z } from "../../schema.js";
import { isInvoiceCalendarTimestamp } from "../accounting/invoice-dates.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { toolResult, toolError, buildParams } from "../../utils.js";

const exportSchema = z.object({
  from: z.string().optional().describe("Continuation token or date string for incremental export"),
  includeRecentChanges: z.boolean().optional().describe("Include recent changes not yet committed"),
});

function feedDescription(resource: string, alias?: string): string {
  if (alias) {
    return `Read the incremental ${resource} export feed for cross-domain bulk synchronization. This is the same feed as ${alias}; use whichever name is available and do not fetch both. Continue immediately with continueFrom while hasMore is true; when false, retain it and wait before polling again. includeRecentChanges may repeat records.`;
  }
  return `Read the incremental ${resource} export feed for bulk synchronization. Start with a date or omit from to start at the beginning of the feed, continue immediately with continueFrom while hasMore is true, and when false retain it and wait before polling again. includeRecentChanges may return records sooner but can repeat them.`;
}

export function registerExportTools(client: ServiceTitanClient, registry: ToolRegistrar): void {
  function register(name: string, operationId: string | null, route: string, resource: string, alias?: string): void {
    const path = `/tenant/{tenant}/export/${route}`;
    registry.register({
      name,
      domain: "export",
      operation: "read",
      description: operationId ? feedDescription(resource, alias) : `Export ${resource}`,
      apiContract: operationId === null
        ? { unsupportedRequest: { method: "get", path } }
        : { operationId },
      schema: exportSchema.shape,
      handler: async params => {
        try {
          const data = await client.get(path, buildParams(exportSchema.parse(params)));
          return toolResult(data, operationId === "Export_Invoices"
            ? { preserveTimestamp: isInvoiceCalendarTimestamp }
            : undefined);
        } catch (error) {
          return toolError(error);
        }
      },
    });
  }

  // Accounting exports
  register("export_invoices", "Export_Invoices", "invoices", "invoices");
  register("export_invoice_items", "Export_InvoiceItems", "invoice-items", "invoice items");
  register("export_invoice_templates", "Export_InvoiceTemplates", "invoice-templates", "invoice templates");
  register("export_payments", "Export_Payments", "payments", "payments");
  register("export_adjustments", "Export_Adjustments", "adjustments", "adjustments");
  register("export_inventory_bills", "Export_InventoryBills", "inventory-bills", "inventory bills");
  register("export_payroll_adjustments", "Export_PayrollAdjustments", "payroll-adjustments", "payroll adjustments");

  // CRM exports
  register("export_customers", "ExportCustomers_GetCustomers", "customers", "customers");
  register("export_customers_contacts", "ExportContacts_CustomersContacts", "customers/contacts", "customers contacts");
  register("export_locations_contacts", "ExportContacts_LocationsContacts", "locations/contacts", "locations contacts");
  register("export_contacts", null, "contacts", "contacts");
  register("export_locations", "ExportLocations_Locations", "locations", "locations");
  register("export_leads", "ExportLeads_Leads", "leads", "leads");
  register("export_bookings", "ExportBookings_Get", "bookings", "bookings");

  // Dispatch exports
  register("export_jobs", "Export_Jobs", "jobs", "jobs");
  register("export_job_notes", "Export_JobNotes", "job-notes", "job notes");
  register("export_job_history", "Export_JobHistory", "job-history", "job history");
  register("export_job_canceled_logs", "Export_JobCancelReasons", "job-canceled-logs", "job canceled logs");
  register("export_job_splits", "Export_JobSplits", "jobs/splits", "job splits");
  register("export_job_cancel_reasons", null, "job-cancel-reasons", "job cancel reasons");
  register("export_appointments", "Export_Appointments", "appointments", "appointments");
  register("export_appointment_assignments", "Export_AppointmentAssignments", "appointment-assignments", "appointment assignments");
  register("export_projects", "Export_Projects", "projects", "projects");
  register("export_project_notes", "Export_ProjectNotes", "project-notes", "project notes");
  register("export_installed_equipment", "Export_ExportInstalledEquipment", "installed-equipment", "installed equipment");

  // People exports
  register("export_technicians", "Export_Technicians", "technicians", "technicians");
  register("export_employees", "Export_Employees", "employees", "employee", "people_employees_export");

  // Pricebook exports
  register("export_services", "Export_Services", "services", "services");
  register("export_materials", "Export_Materials", "materials", "materials");
  register("export_equipment", "Export_Equipment", "equipment", "equipment");

  // Membership exports
  register("export_memberships", "Export_Memberships", "memberships", "memberships");
  register("export_membership_types", "Export_MembershipTypes", "membership-types", "membership types");
  register("export_membership_status_changes", "Export_MembershipStatusChanges", "membership-status-changes", "membership status changes");
  register("export_service_agreements", "Export_ServiceAgreements", "service-agreements", "service agreements");
  register("export_recurring_service_types", "Export_RecurringServiceTypes", "recurring-service-types", "recurring service types");
  register("export_location_recurring_services", null, "location-recurring-services", "location recurring services");
  register("export_location_recurring_service_events", null, "location-recurring-service-events", "location recurring service events");

  // Marketing exports
  register("export_calls", "Export_Calls", "calls", "calls");

  // Payroll exports
  register("export_timesheets", null, "timesheets", "timesheets");
  register("export_timesheet_codes", "Export_TimesheetCodes", "timesheet-codes", "timesheet codes");
  register("export_gross_pay_items", "Export_GrossPayItems", "gross-pay-items", "gross pay items");
  register("export_payroll_settings", "Export_PayrollSettings", "payroll-settings", "payroll settings");

  // Settings exports
  register("export_activities", "Export_Activities", "activities", "timesheet-activity", "settings_activities_export");
  register("export_activity_codes", "Export_ActivityCodes", "activity-codes", "activity-code", "settings_activity_codes_export");
  register("export_business_units", "Export_BusinessUnits", "business-units", "business units");
  register("export_tag_types", "Export_TagTypes", "tag-types", "tag-type", "settings_tag_types_export");

  // Inventory exports
  register("export_purchase_orders", "Export_PurchaseOrders", "purchase-orders", "purchase orders");
  register("export_returns", "Export_Returns", "returns", "returns");
  register("export_transfers", "Export_Transfers", "transfers", "transfers");
}
