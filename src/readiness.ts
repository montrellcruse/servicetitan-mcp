import { createHash } from "node:crypto";
import { ServiceTitanApiError, type ServiceTitanClient } from "./client.js";
import type { ServiceTitanConfig } from "./config.js";
import { getRuntimeOperation } from "./contracts/operations.js";
import { RUNTIME_OPERATIONS } from "./contracts/runtime-operations.js";
import { INTELLIGENCE_REPORT_CONTRACTS, inspectReportDefinition, type ReportContract, type ReportKey } from "./domains/intelligence/report-contracts.js";
import { isRecord } from "./json.js";
import { Logger } from "./logger.js";
import { prepareToolCatalog } from "./prepare-tool-catalog.js";
import { getRequestContext, throwIfAborted } from "./request-context.js";
import type { ToolCatalog, ToolDeclaration } from "./tool-catalog.js";

/** Small documented reads verify module access, not every scope or product entitlement. */
export const READINESS_PROBES = [
  ["crm", "/crm/v2/tenant/{tenant}/customers"],
  ["dispatch", "/jpm/v2/tenant/{tenant}/job-types"],
  ["scheduling", "/dispatch/v2/tenant/{tenant}/business-hours"],
  ["accounting", "/accounting/v2/tenant/{tenant}/invoices"],
  ["pricebook", "/pricebook/v2/tenant/{tenant}/categories"],
  ["payroll", "/payroll/v2/tenant/{tenant}/gross-pay-items"],
  ["memberships", "/memberships/v2/tenant/{tenant}/membership-types"],
  ["marketing", "/marketing/v2/tenant/{tenant}/campaigns"],
  ["inventory", "/inventory/v2/tenant/{tenant}/warehouses"],
  ["people", "/settings/v2/tenant/{tenant}/technicians"],
  ["settings", "/settings/v2/tenant/{tenant}/business-units"],
  ["estimates", "/sales/v2/tenant/{tenant}/estimates"],
  ["reporting", "/reporting/v2/tenant/{tenant}/report-categories"],
  // A representative domain read cannot establish access to these separate scopes.
  ["appointments", "/jpm/v2/tenant/{tenant}/appointments"],
  ["jobs", "/jpm/v2/tenant/{tenant}/jobs"],
  ["payments", "/accounting/v2/tenant/{tenant}/payments"],
  ["calls", "/telecom/v3/tenant/{tenant}/calls"],
  ["bookings", "/crm/v2/tenant/{tenant}/bookings"],
  ["payment-types", "/accounting/v2/tenant/{tenant}/payment-types"],
] as const;

function safeFailure(error: unknown): { httpStatus: number; reason: string } {
  const status = error instanceof ServiceTitanApiError ? error.status : 0;
  const reason = status === 403 ? "Access denied; verify API scope and product entitlement"
    : status === 401 ? "Authentication rejected"
    : status === 404 ? "Operation or report unavailable"
    : status === 429 ? "Rate limited; retry readiness after the reporting cooldown"
    : "Request failed; inspect sanitized server diagnostics";
  return { httpStatus: status, reason };
}

function fingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

type ReadinessOptions = { reports?: boolean; domains?: readonly string[] };

function findExportProbe(tools: readonly Readonly<ToolDeclaration>[], preferredPaths: ReadonlySet<string>): string | undefined {
  const exportScopes = new Set<string>();
  for (const { domain, apiContract } of tools) {
    if (domain !== "export" || !apiContract || !("operationId" in apiContract)) continue;
    const { scopeKey } = getRuntimeOperation(apiContract.operationId);
    if (scopeKey) exportScopes.add(scopeKey);
  }

  // Incremental exports lack a page-size bound. Check a documented paginated read
  // with the same scopes and no required filters, using only the first record.
  let fallback: string | undefined;
  for (const { boundedRead, scopeKey, fullPath } of RUNTIME_OPERATIONS) {
    if (!boundedRead || !exportScopes.has(scopeKey)) continue;
    if (preferredPaths.has(fullPath)) return fullPath;
    fallback ??= fullPath;
  }
  return fallback;
}

function planReports(tools: readonly Readonly<ToolDeclaration>[], reports: boolean | undefined) {
  if (reports === false) return [];
  const requirements = new Map<ReportKey, boolean>();
  for (const tool of tools) {
    for (const key of tool.reports?.optional ?? []) {
      if (!requirements.has(key)) requirements.set(key, false);
    }
    for (const key of tool.reports?.required ?? []) requirements.set(key, true);
  }
  return INTELLIGENCE_REPORT_CONTRACTS.flatMap(contract =>
    reports === true || requirements.has(contract.key)
      ? [{ contract, required: reports === true || requirements.get(contract.key) === true }]
      : []);
}

// Leave capacity for other tools on the shared eight-request client. Each
// worker pulls the next independent GET only after its previous one settles.
const PROBE_CONCURRENCY = 4;

async function runProbes<T, R>(client: ServiceTitanClient, plan: readonly T[], check: (item: T) => Promise<R>): Promise<R[]> {
  const { signal } = getRequestContext();
  const results = new Array<R>(plan.length);
  let next = 0;

  async function worker() {
    while (next < plan.length) {
      throwIfAborted(signal);
      const index = next++;
      results[index] = await check(plan[index]);
      throwIfAborted(signal);
    }
  }

  // Embedded and fixture clients may not expose a capacity. Never rely on
  // the queue to absorb a burst from our own readiness check.
  const workers = Math.min(plan.length, PROBE_CONCURRENCY, client.maxConcurrentRequests ?? PROBE_CONCURRENCY);
  await Promise.all(Array.from({ length: workers }, worker));
  return results;
}

type ModuleStatus =
  | { status: "available" }
  | { status: "unavailable"; httpStatus: number; reason: string }
  | { status: "unverified"; reason: string };

function validListProbe(response: unknown): boolean {
  if (Array.isArray(response)) return response.length <= 1 && response.every(isRecord);
  if (!isRecord(response) || !Array.isArray(response.data) || typeof response.hasMore !== "boolean") return false;
  if (response.page !== undefined && response.page !== 1) return false;
  return response.data.length <= 1 && response.data.every(isRecord) && (!response.hasMore || response.data.length === 1);
}

async function checkModules(
  client: ServiceTitanClient,
  tools: readonly Readonly<ToolDeclaration>[],
  domains?: readonly string[],
) {
  const selected = tools.filter(tool => !domains || domains.includes(tool.domain));
  const required = new Set(selected.map(tool => tool.domain));
  const dependencies = new Set<string>();
  for (const tool of selected) {
    for (const domain of tool.readinessDomains ?? []) {
      required.add(domain);
      dependencies.add(domain);
    }
    for (const domain of tool.optionalReadinessDomains ?? []) dependencies.add(domain);
  }
  const plan: Array<readonly [domain: string, path: string]> =
    READINESS_PROBES.filter(([domain]) => required.has(domain) || dependencies.has(domain));
  const paths = new Set(plan.map(([, path]) => path));
  const listPaths = new Set(plan.filter(([domain]) => dependencies.has(domain)).map(([, path]) => path));
  const modules: Array<ModuleStatus & { domain: string; path?: string; required: boolean }> = [];
  for (const domain of dependencies) {
    if (!plan.some(([name]) => name === domain)) {
      modules.push({ domain, required: required.has(domain), status: "unverified", reason: "No bounded read declared" });
    }
  }

  if (required.has("export")) {
    const path = findExportProbe(tools, paths);
    if (path) {
      paths.add(path);
      plan.push(["export", path]);
    } else {
      modules.push({ domain: "export", required: true, status: "unverified", reason: "No bounded read shares the scopes of a selected export" });
    }
  }

  const byPath = new Map<string, ModuleStatus>(await runProbes(client, [...paths], async path => {
    try {
      const response = await client.get(path, { page: 1, pageSize: 1 });
      if (listPaths.has(path) && !validListProbe(response)) {
        return [path, { status: "unverified", reason: "Invalid list response" }] as const;
      }
      return [path, { status: "available" }] as const;
    } catch (error) {
      return [path, { status: "unavailable", ...safeFailure(error) }] as const;
    }
  }));

  for (const [domain, path] of plan) modules.push({ domain, path, required: required.has(domain), ...byPath.get(path)! });
  return modules;
}

async function checkReport(
  client: ServiceTitanClient,
  config: ServiceTitanConfig,
  { contract, required }: { contract: ReportContract; required: boolean },
) {
  const { key } = contract;
  try {
    const { binding, definition, errors } = await inspectReportDefinition(client, contract, config.reportBindings);
    const fields = (Array.isArray(definition?.fields) ? definition.fields : [])
      .filter((f): f is Record<string, unknown> => !!f && typeof f === "object")
      .map(f => ({ name: f.name, dataType: f.dataType }));
    const parameters = (Array.isArray(definition?.parameters) ? definition.parameters : [])
      .filter((p): p is Record<string, unknown> => !!p && typeof p === "object")
      .map(p => ({ name: p.name, dataType: p.dataType, isArray: p.isArray, isRequired: p.isRequired }));
    return {
      key, binding, required, status: errors.length ? "incompatible" : "available", errors,
      definitionFingerprint: fingerprint({ fields, parameters }), fields, parameters,
      ...(key === "166" ? { grossPayAvailable: fields.some(f => f.name === "GrossPay") } : {}),
    };
  } catch (error) {
    return { key, required, status: "unavailable", ...safeFailure(error) };
  }
}

export async function checkReadiness(
  client: ServiceTitanClient,
  config: ServiceTitanConfig,
  options: ReadinessOptions = {},
): Promise<Record<string, unknown>> {
  const logger = new Logger(config.logLevel, [config.clientSecret, config.appKey]);
  const catalog = await prepareToolCatalog(config, client, logger);
  return checkCatalogReadiness(client, config, catalog, options);
}

export async function checkCatalogReadiness(
  client: ServiceTitanClient,
  config: ServiceTitanConfig,
  catalog: ToolCatalog,
  options: ReadinessOptions = {},
): Promise<Record<string, unknown>> {
  const manifest = {
    schemaVersion: 1,
    checkedAt: new Date().toISOString(),
    environment: config.environment,
    timezone: config.timezone,
    readonly: config.readonlyMode,
    scopeCoverage: "Representative read access only; write scopes and unprobed operations are not certified",
  };
  const { signal } = getRequestContext();
  throwIfAborted(signal);
  try {
    await client.ensureToken();
  } catch (error) {
    throwIfAborted(signal);
    return { ...manifest, status: "unavailable", authentication: "failed", failure: safeFailure(error) };
  }
  throwIfAborted(signal);

  const tools = catalog.getSelectedTools();
  const modules = await checkModules(client, tools, options.domains);
  const reports = await runProbes(client, planReports(tools, options.reports), item => checkReport(client, config, item));
  const partial = modules.some(probe => probe.required && probe.status !== "available")
    || reports.some(report => report.required && report.status !== "available");
  const limitations = [
    "One company configuration per manifest",
    "No business records are retained",
    "Readiness does not reconcile KPI amounts against dashboards",
  ];
  for (const { domain, required, status } of modules) {
    if (!required && status !== "available") limitations.push(`Optional module ${domain} is ${status}`);
  }
  for (const { key, required, status } of reports) {
    if (!required && status !== "available") limitations.push(`Optional report ${key} is ${status}`);
  }
  return { ...manifest, status: partial ? "partial" : "ready", authentication: "ok", modules, reports, limitations };
}
