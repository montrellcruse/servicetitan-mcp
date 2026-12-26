import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import { AuditLogger } from "./audit.js";
import type { ServiceTitanClient } from "./client.js";
import type { ServiceTitanConfig } from "./config.js";
import type { ReportKey } from "./domains/intelligence/report-contracts.js";
import { isRecord } from "./json.js";
import type { Logger } from "./logger.js";
import { hasUnsafeReadId } from "./resource-json.js";
import { getRequestContext, withRequestContext } from "./request-context.js";
import { type ResultChunk, ResultDelivery, toolError } from "./result-delivery.js";
import { z, type ZodType } from "./schema.js";
import type { ToolResponse } from "./types.js";
import { DOMAIN_FILTER_REASON, ToolCatalog, type ToolDeclaration } from "./tool-catalog.js";
import { auditMutation, checkMutation, inputShape } from "./tool-mutations.js";

export type ToolOperation = "read" | "write" | "delete";
export const EXPERIMENTAL_MUTATION_NOTICE = "EXPERIMENTAL: This mutation has not been verified against a live ServiceTitan Integration environment. ";
export type ToolAnnotationOverrides = Omit<ToolAnnotations, "readOnlyHint">;

/**
 * MCP tool annotations derived from the tool's operation. Mutating operations
 * default to destructive because `destructiveHint: false` means additive-only
 * in the MCP specification. Every tool talks to the ServiceTitan API, so
 * openWorldHint is always true.
 */
const DEFAULT_ANNOTATIONS: Record<ToolOperation, ToolAnnotations> = {
  read: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
  write: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
  delete: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: true,
  },
};

export interface ToolDefinition {
  name: string;
  domain: string;
  operation: ToolOperation;
  schema: Record<string, ZodType>;
  handler: (params: unknown, extra?: ToolHandlerExtra) => Promise<ToolResponse>;
  description: string;
  /** Overrides for hints not fixed by `operation`; `readOnlyHint` cannot be overridden. */
  annotations?: ToolAnnotationOverrides;
  /** Pinned operation identity or the candidate request for a documented exclusion. */
  apiContract?: { operationId: string } | { unsupportedRequest: { method: string; path: string } };
  reports?: { required?: readonly ReportKey[]; optional?: readonly ReportKey[] };
  /** Additional modules needed for this tool's default behavior. */
  readinessDomains?: readonly string[];
  /** Bounded list probes for opt-in metrics or name resolution. */
  optionalReadinessDomains?: readonly string[];
  cacheTtlMs?: number;
  cacheKeyParams?: (params: unknown) => unknown;
}

/** Domain registration needs no access to SDK sessions or execution state. */
export type ToolRegistrar = Pick<ToolRegistry, "register" | "timezone" | "reportBindings">;

export type DomainLoader = (
  client: ServiceTitanClient,
  registry: ToolRegistrar,
) => void;

export interface ToolHandlerExtra {
  authInfo?: {
    clientId?: string;
    extra?: Record<string, unknown>;
  };
  signal?: AbortSignal;
  sessionId?: string;
  _meta?: Record<string, unknown>;
  requestInfo?: {
    headers?: Record<string, string | string[] | undefined>;
  };
}

const OUTPUT_SCHEMA = z.object({}).passthrough();

function registration(tool: ToolDeclaration, reusable = false) {
  const defaults = DEFAULT_ANNOTATIONS[tool.operation];
  const schema = inputShape(tool);
  // The SDK accepts raw shapes for one-off registrations and chooses its
  // own default validator when there are no arguments.
  const inputSchema = reusable && Object.keys(schema).length ? z.object(schema) : schema;
  return {
    description: tool.operation === "read" ? tool.description : EXPERIMENTAL_MUTATION_NOTICE + tool.description,
    annotations: { ...defaults, ...tool.annotations, readOnlyHint: defaults.readOnlyHint },
    schema,
    inputSchema,
  };
}

// A prepared deployment creates many MCP sessions with the same declarations.
// Reuse their validators and discovery metadata, never callbacks or result stores.
const registrations = new WeakMap<ToolDeclaration, ReturnType<typeof registration>>();

function sharedRegistration(tool: ToolDeclaration) {
  let definition = registrations.get(tool);
  if (!definition) {
    definition = registration(tool, true);
    registrations.set(tool, definition);
  }
  return definition;
}

function callerIdentity(auth: ToolHandlerExtra["authInfo"]): string | undefined {
  // Only the transport establishes identity. Tool arguments, request headers
  // and MCP metadata are controlled by the caller.
  if (!auth) return;
  const clientId = typeof auth.clientId === "string" && auth.clientId.trim();
  if (clientId) return clientId.toLowerCase();
  if (!isRecord(auth.extra)) return;
  for (const key of ["caller", "user", "username", "email", "sub"]) {
    if (!Object.hasOwn(auth.extra, key)) continue;
    const value = auth.extra[key];
    const identity = typeof value === "string" && value.trim();
    if (identity) return identity.toLowerCase();
  }
}

export class ToolRegistry {
  private readonly registeredTools: ToolDefinition[] = [];
  private client: ServiceTitanClient | null = null;
  private activeCalls = 0;
  private sessionResults?: ResultDelivery;
  readonly catalog: ToolCatalog;

  constructor(
    private readonly server: McpServer | undefined,
    private readonly config: ServiceTitanConfig,
    private readonly logger: Logger,
    private readonly auditLogger: AuditLogger = new AuditLogger(logger),
    catalog?: ToolCatalog,
  ) { this.catalog = new ToolCatalog(config, catalog); }

  attachClient(client: ServiceTitanClient): void {
    this.client = client;
  }

  get hasActiveToolCalls(): boolean {
    return this.activeCalls > 0;
  }

  /**
   * Returns the configured tenant timezone (IANA string, defaults to "UTC").
   * Intelligence tools use this to convert YYYY-MM-DD date inputs to correct UTC boundaries.
   */
  get timezone(): string {
    return this.config.timezone;
  }

  get reportBindings(): NonNullable<ServiceTitanConfig["reportBindings"]> {
    return this.config.reportBindings ?? {};
  }

  getUnavailableTools(): Record<string, string> {
    return Object.fromEntries(this.catalog.getInventory().flatMap(({ tool, exclusionReason }) =>
      exclusionReason ? [[tool.name, exclusionReason]] : []));
  }

  clearResults(): void {
    // An embedder may reconnect to a new transport. Calls still in flight
    // keep the closed publisher of their original session.
    this.sessionResults?.close();
    this.sessionResults = undefined;
  }

  private get resultDelivery(): ResultDelivery {
    return this.sessionResults ??= new ResultDelivery();
  }

  readResult(resultId: string, offset: number): ResultChunk {
    return this.resultDelivery.read(resultId, offset, this.config.maxResponseChars);
  }

  validateSelection(): void { this.catalog.validateSelection(); }

  register(tool: ToolDefinition): void {
    const entry = this.catalog.add(tool);
    if (this.server && !entry.exclusionReason) {
      this.registerSelected(this.server, entry.tool, tool.handler, registration(entry.tool));
    }
  }

  registerCatalog(handlers: Readonly<Record<string, ToolDefinition["handler"]>>): void {
    if (!this.server) throw new Error("Tool registration requires an MCP server");
    for (const tool of this.catalog.getSelectedTools()) {
      const handler = tool.handler ?? handlers[tool.name];
      if (!handler) throw new Error(`Missing handler for "${tool.name}"`);
      this.registerSelected(this.server, tool, handler, sharedRegistration(tool));
    }
  }

  private registerSelected(
    server: McpServer,
    tool: ToolDeclaration,
    handler: ToolDefinition["handler"],
    { description, annotations, schema, inputSchema }: ReturnType<typeof registration>,
  ): void {
    const invoke: ToolDefinition["handler"] = (params, extra) => this.invoke(tool, handler, params, extra);
    server.registerTool(tool.name, { description, inputSchema, outputSchema: OUTPUT_SCHEMA, annotations }, invoke);
    this.registeredTools.push({ ...tool, description, schema, handler: invoke });
  }

  registerDomain(name: string, loader: DomainLoader): void {
    if (!this.client) {
      this.logger.warn("Skipped domain registration because client is unavailable", {
        domain: name,
      });
      return;
    }

    try {
      loader(this.client, this);
      this.logger.debug("Loaded domain module", { domain: name });
    } catch (error) {
      this.logger.error("Failed to load domain module", {
        domain: name,
        error: error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  getStats(): { registered: number; skipped: number; byDomain: Record<string, number> } {
    return this.catalog.getStats();
  }

  getRegisteredTools(): ToolDefinition[] {
    return [...this.registeredTools];
  }

  logSummary(): void {
    const { registered, skipped } = this.catalog.getStats();
    const domainFiltered = this.catalog.getInventory().filter(entry => entry.exclusionReason === DOMAIN_FILTER_REASON).length;
    this.logger.info(
      `Registered ${registered} tools (${skipped} skipped, ${domainFiltered} domain-filtered)`,
      { registered, skipped, domainFiltered },
    );
  }

  private async invoke(
    tool: ToolDeclaration,
    handler: ToolDefinition["handler"],
    params: unknown,
    extra?: ToolHandlerExtra,
  ): Promise<ToolResponse> {
    const deadline = new AbortController();
    const timeoutMs = this.config.toolTimeoutMs ?? 900_000;
    const deadlineAt = Date.now() + timeoutMs;
    const timer = setTimeout(
      () => deadline.abort(new Error("Tool execution deadline exceeded")),
      timeoutMs,
    );
    timer.unref();
    const signal = extra?.signal ? AbortSignal.any([extra.signal, deadline.signal]) : deadline.signal;
    try {
      return await withRequestContext({
        signal,
        deadlineAt,
        timezone: this.config.timezone,
        maxResponseChars: this.config.maxResponseChars,
        mutatingOperation: false,
        resultDelivery: this.resultDelivery,
      }, async () => {
        if (signal.aborted) return toolError("Tool execution cancelled");
        const context = { ...extra, signal };
        // An admitted upstream call may still occupy the last slot during drain.
        const localRead = tool.domain === "_system" && tool.operation === "read" && tool.name === "st_result_read";
        if (localRead && getRequestContext().drainingHttpSession) return this.execute(tool, handler, params, context);
        if (this.activeCalls >= (this.config.maxConcurrentToolCalls ?? 16)) {
          return toolError("Server is busy; retry after active tool calls complete");
        }
        this.activeCalls++;
        try {
          return await this.execute(tool, handler, params, context);
        } finally {
          this.activeCalls--;
        }
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async execute(
    tool: ToolDeclaration,
    handler: ToolDefinition["handler"],
    input: unknown,
    extra: ToolHandlerExtra,
  ): Promise<ToolResponse> {
    const { allowedCallers } = this.config;
    if (allowedCallers != null) {
      const caller = callerIdentity(extra.authInfo);
      if (!caller) return toolError("Authorization failed: caller identity unavailable");
      if (!allowedCallers.includes(caller)) return toolError("Authorization failed: caller not permitted");
    }

    const params = isRecord(input) ? { ...input } : {};
    const mutating = tool.operation !== "read";
    if (!mutating && hasUnsafeReadId(params)) {
      return toolError("Unsafe numeric ID. Keep the original decimal string and use a string ID filter when available.");
    }
    if (mutating) {
      const blocked = checkMutation(this.config, tool, params);
      if (blocked) return blocked;
      delete params.confirm;
      if (tool.operation === "write") delete params._confirmed;
    }

    let result: ToolResponse;
    try {
      result = mutating
        ? await withRequestContext({ mutatingOperation: true }, () => handler(params, extra))
        : await handler(params, extra);
    } catch (error) {
      result = toolError(error);
    }
    if (mutating) auditMutation(this.auditLogger, this.logger, tool, params, result);
    return result;
  }
}
