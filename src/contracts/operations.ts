import { OFFICIAL_OPERATIONS } from "./official-operations.generated.js";
import { RUNTIME_OPERATIONS, type RuntimeOperation } from "./runtime-operations.js";
import type { OfficialOperationContract } from "./types.js";

interface Route {
  operation: RuntimeOperation;
  shortPattern: RegExp;
  fullPattern: RegExp;
  parameterCount: number;
}

const byResource = new Map<string, Route[]>();
const byId = new Map<string, RuntimeOperation[]>();

function templatePattern(template: string): RegExp {
  const literals = template.split(/\{[^}]+\}/g);
  const pattern = literals.map(part => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^/]+");
  return new RegExp(`^${pattern}$`);
}

// Every pinned endpoint has a literal resource segment immediately after the
// tenant. The key narrows the search, never authorizes a partial path match.
function resourceName(path: string): string {
  return /\/tenant\/[^/]+\/([^/]+)/.exec(path)?.[1] ?? "";
}

for (const operation of RUNTIME_OPERATIONS) {
  const resource = resourceName(operation.path);
  if (!resource || resource.includes("{")) throw new Error(`Missing pinned resource for ${operation.id}`);
  const routes = byResource.get(resource) ?? [];
  routes.push({
    operation,
    shortPattern: templatePattern(operation.path),
    fullPattern: templatePattern(operation.fullPath),
    parameterCount: operation.fullPath.match(/\{[^}]+\}/g)?.length ?? 0,
  });
  byResource.set(resource, routes);

  const matches = byId.get(operation.id) ?? [];
  matches.push(operation);
  byId.set(operation.id, matches);
}

// A literal segment such as /gl-accounts/types wins over /gl-accounts/{id}.
for (const routes of byResource.values()) {
  routes.sort((a, b) => a.parameterCount - b.parameterCount
    || b.operation.fullPath.length - a.operation.fullPath.length);
}

export function routesFor(path: string): readonly Route[] {
  return byResource.get(resourceName(path)) ?? [];
}

export function getRuntimeOperation(id: string): RuntimeOperation {
  const matches = byId.get(id);
  if (matches?.length !== 1) {
    throw new Error(`Expected one pinned ServiceTitan operation ${id}; found ${matches?.length ?? 0}`);
  }
  return matches[0];
}

export function findRuntimeOperation(path: string, method?: string): RuntimeOperation | undefined {
  const verb = method?.toUpperCase();
  return routesFor(path).find(({ operation, fullPattern }) =>
    (verb === undefined || operation.method === verb) && fullPattern.test(path)
  )?.operation;
}

/** Tooling can inspect the authoritative contract without a second matcher. */
export function findOfficialOperation(method: string, resolvedFullPath: string): OfficialOperationContract | undefined {
  const match = findRuntimeOperation(resolvedFullPath, method);
  return match && OFFICIAL_OPERATIONS[match.sourceIndex];
}
