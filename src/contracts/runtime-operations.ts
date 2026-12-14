import { OFFICIAL_OPERATIONS } from "./official-operations.generated.js";

// The build evaluates this projection once. Keep the full response schemas and
// parameter documentation available to contract tooling, out of server startup.
export const RUNTIME_OPERATIONS = OFFICIAL_OPERATIONS.map((operation, sourceIndex) => {
  const { id, document, method, moduleBasePath, path, fullPath, scopes, parameters, request } = operation;
  const boundedRead = method === "GET" && !path.includes("/export/")
    && !parameters.some(p => p.required && (p.in !== "path" || p.name !== "tenant"))
    && ["page", "pageSize"].every(name => parameters.some(p => p.in === "query" && p.name === name));

  const scopeKey = [...scopes].sort().join(" ");
  return { sourceIndex, id, document, method, moduleBasePath, path, fullPath, scopeKey, boundedRead, request };
});

export type RuntimeOperation = typeof RUNTIME_OPERATIONS[number];
