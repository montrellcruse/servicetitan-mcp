import { type AuditEntry, type AuditLogger, sanitizeParams } from "./audit.js";
import { ExperimentalWritesDisabledError, type ServiceTitanConfig } from "./config.js";
import { isRecord } from "./json.js";
import type { Logger } from "./logger.js";
import type { ToolDeclaration } from "./tool-catalog.js";
import { getResponseDeliveryFailure, toolError, toolResult } from "./result-delivery.js";
import { z } from "./schema.js";
import type { ToolResponse } from "./types.js";

const CONFIRM_DELETE = z.boolean().optional().default(false)
  .describe("Set to true to confirm this potentially destructive action");
const CONFIRM_WRITE = z.boolean().optional()
  .describe("Set to true to confirm this write operation");

export function inputShape({ schema, operation }: ToolDeclaration): ToolDeclaration["schema"] {
  switch (operation) {
    case "read": return schema;
    case "delete": return { ...schema, confirm: schema.confirm ?? CONFIRM_DELETE };
    case "write": return { ...schema, _confirmed: schema._confirmed ?? CONFIRM_WRITE };
  }
}

function resourceName(name: string): string {
  const segments = name.split("_");
  return segments.length < 3 ? name : segments.slice(1, -1).join("_");
}

function resourceId(params: Record<string, unknown>): number | string | undefined {
  if (typeof params.id === "number" || typeof params.id === "string") return params.id;
  for (const [key, value] of Object.entries(params)) {
    if (/id$/i.test(key) && (typeof value === "number" || typeof value === "string")) return value;
  }
}

/** Check runtime policy even for tools already selected at startup. Confirmations
 * prevent mistakes. The registry checks caller identity before reaching here. */
export function checkMutation(
  config: ServiceTitanConfig,
  tool: ToolDeclaration,
  params: Record<string, unknown>,
): ToolResponse | undefined {
  if (config.readonlyMode) return toolError("Readonly mode: operation not permitted");
  if (config.experimentalWrites !== true) return toolError(new ExperimentalWritesDisabledError());
  if (tool.operation === "write" && config.confirmWrites && params._confirmed !== true) {
    return toolError("Write confirmation required. Re-call with _confirmed: true to proceed.");
  }
  if (tool.operation === "delete" && params.confirm !== true) {
    const resource = resourceName(tool.name);
    return toolResult({
      action: "DELETE",
      resource,
      id: resourceId(params),
      warning: `This will permanently delete the ${resource}.`,
      confirm: `Call ${tool.name} again with confirm=true to proceed.`,
    });
  }
}

function auditEntry(tool: ToolDeclaration, params: Record<string, unknown>, result: ToolResponse): AuditEntry {
  // Only the delivery layer can attest to a completed mutation. An upstream
  // response can contain the same error code without proving completion.
  const delivery = getResponseDeliveryFailure(result);
  const error = result.structuredContent?.error;
  const text = result.content?.[0]?.text;
  return {
    timestamp: new Date().toISOString(),
    tool: tool.name,
    operation: tool.operation as AuditEntry["operation"],
    domain: tool.domain,
    resource: resourceName(tool.name),
    resourceId: resourceId(params),
    params: sanitizeParams(params),
    success: delivery?.mutationCompleted === true || !result.isError,
    ...(delivery ? { deliveryError: delivery.code } : {}),
    ...(isRecord(error) && error.outcomeUnknown === true ? { outcomeUnknown: true } : {}),
    error: result.isError ? text ?? "Tool execution failed" : undefined,
  };
}

/** Observe asynchronous adapters without making audit delivery a condition
 * of success. Even entry construction can throw, e.g. an embedder's getter. */
export function auditMutation(
  audit: AuditLogger,
  logger: Logger,
  tool: ToolDeclaration,
  params: Record<string, unknown>,
  result: ToolResponse,
): void {
  const reportFailure = () => {
    try {
      void Promise.resolve(logger.error("Audit recording failed; business result preserved.")).catch(() => {});
    } catch { /* No functioning diagnostic sink is available. */ }
  };
  try {
    void Promise.resolve(audit.log(auditEntry(tool, params, result))).catch(reportFailure);
  } catch {
    reportFailure();
  }
}
