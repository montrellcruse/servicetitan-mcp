import { TtlCache } from "../../cache.js";
import { PaginationLimitError } from "../../pagination.js";
import { stableJson } from "../../json.js";
import { ServiceTitanApiError, type ServiceTitanClient } from "../../client.js";
import { getRequestContext, sleepWithSignal, throwIfAborted, withRequestContext } from "../../request-context.js";
import { SharedRequests } from "../../shared-requests.js";
import { getErrorMessage } from "./helpers.js";
import { getReportContract, resolveReportBinding, type ReportBinding, type ReportContract } from "./report-contracts.js";
import { ReportPages, type ReportExecution } from "./report-pages.js";

export { getReportContract, INTELLIGENCE_REPORT_CONTRACTS, inspectReportDefinition, resolveReportBinding, validateReportDefinition } from "./report-contracts.js";
export type { ReportBinding, ReportContract, ReportDefinition, ReportKey } from "./report-contracts.js";
export type { ReportExecution, ReportRow } from "./report-pages.js";

interface ExecutorOptions {
  cooldownMs?: number;
  pageSize?: number;
  maxPages?: number;
  maxRows?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  signal?: AbortSignal;
}

type Parameter = { name: string; value: unknown };
const MAX_CACHED_RESULTS = 100;
const REPORT_COOLDOWN_MS = 65_000;

interface ReportBudget {
  earliestLastStart: number;
  deadlines: Map<AbortController, number>;
}

function deadlineError(report: string) {
  return new PaginationLimitError(
    `Report ${report} cannot start all required pages before the tool deadline. ` +
    "Narrow the date range or increase ST_TOOL_TIMEOUT_MS and the host timeout.",
  );
}

/** ServiceTitan spaces executions of the same physical report, even when
 * different logical reports or date ranges are bound to that report. */
class ReportSchedule {
  private readonly pending = new SharedRequests<ReportExecution>();
  private readonly budgets = new Map<string, ReportBudget>();
  private readonly cache = new TtlCache<ReportExecution>(REPORT_COOLDOWN_MS, MAX_CACHED_RESULTS);
  private tail: Promise<void> = Promise.resolve();
  private lastStartedAt?: number;

  run(
    key: string,
    report: string,
    options: ExecutorOptions,
    load: (beforePage: (minimumPages: number) => Promise<void>) => Promise<ReportExecution>,
  ): Promise<ReportExecution> {
    const caller = options.signal ?? getRequestContext().signal;
    throwIfAborted(caller);
    const now = options.now ?? Date.now;
    const cooldown = options.cooldownMs ?? (process.env.NODE_ENV === "test" ? 0 : REPORT_COOLDOWN_MS);
    const cached = this.cache.get(key, now());
    if (cached) return Promise.resolve(cached);

    // Each waiter has its own deadline. An earlier caller cannot shorten a
    // shared execution for a later caller with enough time to finish it.
    const deadline = getRequestContext().deadlineAt ?? Infinity;
    const budget = this.budgets.get(key) ?? { earliestLastStart: 0, deadlines: new Map<AbortController, number>() };
    if (budget.earliestLastStart >= deadline) return Promise.reject(deadlineError(report));
    this.budgets.set(key, budget);
    const controller = new AbortController();
    budget.deadlines.set(controller, deadline);
    const waiter = caller ? AbortSignal.any([caller, controller.signal]) : controller.signal;

    // Join an identical execution before entering the queue. Otherwise a
    // different range ahead of us could outlast the identical result's TTL.
    return this.pending.run(key, waiter, signal => {
      const beforePage = async (minimumPages: number) => {
        throwIfAborted(signal);
        const current = now();
        const remaining = this.lastStartedAt === undefined ? 0 : Math.max(0, this.lastStartedAt + cooldown - current);
        budget.earliestLastStart = current + remaining + (minimumPages - 1) * cooldown;
        if ([...budget.deadlines.values()].every(limit => limit <= budget.earliestLastStart)) throw deadlineError(report);
        for (const [consumer, limit] of budget.deadlines) {
          if (limit <= budget.earliestLastStart) consumer.abort(deadlineError(report));
        }
        if (remaining > 0) {
          if (options.sleep) await options.sleep(remaining);
          else await sleepWithSignal(remaining, signal);
        }
        throwIfAborted(signal);
        this.lastStartedAt = now();
      };

      const request = this.tail.then(async () => {
        throwIfAborted(signal);
        const result = await withRequestContext({ signal, resultDelivery: undefined }, () => load(beforePage));
        throwIfAborted(signal);
        if (result.complete && cooldown > 0) this.cache.set(key, result, cooldown, now());
        return result;
      });
      // A failed or abandoned request still releases its place in the queue.
      this.tail = request.then(() => {}, () => {});
      return request;
    }).catch(error => {
      throw waiter.reason instanceof PaginationLimitError ? waiter.reason : error;
    }).finally(() => {
      budget.deadlines.delete(controller);
      if (!budget.deadlines.size) this.budgets.delete(key);
    });
  }
}

const schedules = new WeakMap<ServiceTitanClient, Map<string, ReportSchedule>>();

function scheduleFor(client: ServiceTitanClient, binding: ReportBinding): ReportSchedule {
  let reports = schedules.get(client);
  if (!reports) {
    reports = new Map();
    schedules.set(client, reports);
  }
  const id = `${binding.category}:${binding.reportId}`;
  let schedule = reports.get(id);
  if (!schedule) {
    schedule = new ReportSchedule();
    reports.set(id, schedule);
  }
  return schedule;
}

function validateParameters(contract: ReportContract, parameters: Parameter[]): void {
  const supplied = new Set(parameters.map(parameter => parameter.name));
  const missing = contract.requiredParameters.filter(name => !supplied.has(name));
  if (missing.length) throw new Error(`Report ${contract.key} is missing required parameters: ${missing.join(", ")}`);
  for (const { name, value } of parameters) {
    if (contract.parameterTypes?.[name] === "Number" && typeof value !== "number") {
      throw new Error(`Report ${contract.key} parameter ${name} must be a number`);
    }
  }
}

export async function executeReport(
  client: ServiceTitanClient,
  key: string,
  parameters: Parameter[],
  overrides?: Record<string, ReportBinding>,
  options: ExecutorOptions = {},
): Promise<ReportExecution> {
  const contract = getReportContract(key);
  validateParameters(contract, parameters);
  const binding = resolveReportBinding(key, overrides);
  const { pageSize = 1_000, maxPages = 20, maxRows = 100_000 } = options;
  const requestKey = stableJson([key, parameters, pageSize, maxPages, maxRows]);

  return scheduleFor(client, binding).run(requestKey, key, options, async beforePage => {
    const pages = new ReportPages(contract, pageSize, maxRows);
    for (let page = 1; page <= maxPages; page++) {
      await beforePage(pages.minimumPagesRemaining());
      let response: unknown;
      try {
        response = await client.post(
          `/tenant/{tenant}/report-category/${binding.category}/reports/${binding.reportId}/data`,
          { parameters },
          { page, pageSize, includeTotal: true },
        );
      } catch (error) {
        const message = `Report ${key} page ${page} failed: ${getErrorMessage(error)}`;
        if (error instanceof ServiceTitanApiError) {
          throw new ServiceTitanApiError(error.status, message, error.path, error.details);
        }
        throw new Error(message);
      }
      throwIfAborted(getRequestContext().signal);
      if (!pages.append(response, page)) return pages.finish(binding, page);
    }
    throw new Error(`Report ${key} exceeded the ${maxPages}-page safety limit`);
  });
}
