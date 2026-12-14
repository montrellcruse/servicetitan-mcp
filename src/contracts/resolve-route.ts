import { findRuntimeOperation, routesFor } from "./operations.js";
import type { RuntimeOperation } from "./runtime-operations.js";

// Pricebook owns the unqualified category tools. Marketing callers must supply
// their module explicitly. Other ambiguous routes are rejected.
const PRICEBOOK_CATEGORIES = /^\/tenant\/[^/]+\/categories(?:\/[^/]+)?$/;
const VERSION = /^\/v\d+(?=\/tenant\/)/;

function resolveModulePath(path: string, original: string): string {
  const unversioned = path.replace(VERSION, "");
  const routes = routesFor(unversioned);

  // Telecom places its version in the operation path. Try explicit versions
  // first, then ordinary paths, and finally the unversioned alias for v2 calls.
  const candidates = path === unversioned ? [path] : [path, unversioned];
  if (!path.startsWith("/v2/")) candidates.push(`/v2${unversioned}`);

  for (const candidate of candidates) {
    let owner: string | undefined;
    let bestParameterCount: number | undefined;
    for (const { operation, shortPattern, parameterCount } of routes) {
      if (bestParameterCount !== undefined && parameterCount > bestParameterCount) break;
      if (!shortPattern.test(candidate)) continue;
      if (owner && owner !== operation.moduleBasePath) {
        if (!PRICEBOOK_CATEGORIES.test(unversioned)) {
          throw new Error(`Ambiguous pinned ServiceTitan contract route for path: ${original}`);
        }
        owner = "/pricebook/v2";
      } else {
        owner = operation.moduleBasePath;
      }
      bestParameterCount = parameterCount;
    }
    if (owner) return owner + candidate;
  }
  throw new Error(`No pinned ServiceTitan contract route for path: ${original}`);
}

/** Select the owning module before checking the verb, even for a literal that
 * could otherwise match a different module's parameterized endpoint. */
export function resolveServiceTitanRequest(path: string, tenantId: string, method?: string): {
  path: string;
  operation: RuntimeOperation;
} {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const withTenant = normalized.replaceAll("{tenant}", () => tenantId);
  const resolved = withTenant.startsWith("/tenant/") || VERSION.test(withTenant)
    ? resolveModulePath(withTenant, normalized)
    : withTenant;
  const operation = findRuntimeOperation(resolved, method);
  if (!operation) {
    throw new Error(`No pinned ServiceTitan ${method?.toUpperCase() ?? "API"} contract for path: ${resolved}`);
  }
  return { path: resolved, operation };
}

export function resolveServiceTitanPath(path: string, tenantId: string, method?: string): string {
  return resolveServiceTitanRequest(path, tenantId, method).path;
}
