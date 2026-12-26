import { isRecord } from "./json.js";

// Most identifiers follow the id/*Id convention. These additional keys are
// int64 references in the pinned operation responses.
const referenceFields = new Set(["createdBy", "modifiedBy", "soldBy", "appliedTo"]);
const referenceLists = new Set([
  "businessUnits", "technicians", "categories", "upgrades", "recommendations", "tagTypes", "visibleToRoles",
  "variationsOrConfigurableEquipment", "variationsOrConfigurableMaterials",
]);

function idField(key: string): boolean {
  return key === "id" || key.endsWith("Id") || referenceFields.has(key);
}

function idList(key: string): boolean {
  return key === "ids" || key.endsWith("Ids") || key.endsWith("IdList") || referenceLists.has(key);
}

function unsafeNumber(value: unknown): boolean {
  return typeof value === "number" && !Number.isSafeInteger(value);
}

/** A numeric argument may already have been rounded by the MCP transport. */
export function hasUnsafeReadId(params: Record<string, unknown>): boolean {
  return Object.entries(params).some(([key, value]) =>
    (idField(key) && unsafeNumber(value)) || (idList(key) && Array.isArray(value) && value.some(unsafeNumber)));
}

/** Keep the source digits of unsafe int64 identifiers. Never reinterpret amounts or cursors. */
export function parseResourceResponse(data: unknown, operationId: string): unknown {
  if (typeof data !== "string") return data;
  // A reviver sees array elements before it knows the enclosing property or
  // report column. Retain just the exceptional numeric tokens until then.
  const tokens = new WeakMap<unknown[], Map<number, string>>();
  function revive(this: unknown, key: string, value: unknown, context?: { source?: string }): unknown {
    if (Array.isArray(value) && idList(key)) {
      for (const [index, digits] of tokens.get(value) ?? []) value[index] = digits;
    }
    if (!unsafeNumber(value) || !context?.source || !/^-?\d+$/.test(context.source)) return value;
    if (idField(key) || (key === "" && operationId === "Locations_GetPreferredTechnician")) return context.source;
    if (Array.isArray(this)) {
      let entries = tokens.get(this);
      if (!entries) {
        entries = new Map();
        tokens.set(this, entries);
      }
      entries.set(Number(key), context.source);
    }
    return value;
  }

  let parsed: unknown;
  try {
    if (!/\d{16}/.test(data)) return JSON.parse(data);
    parsed = JSON.parse(data, revive);
  } catch (error) {
    if (error instanceof SyntaxError) return data;
    throw error;
  }

  if (operationId === "ReportCategoryReports_GetData" && isRecord(parsed)
      && Array.isArray(parsed.fields) && Array.isArray(parsed.data)) {
    for (const row of parsed.data) {
      if (!Array.isArray(row)) continue;
      for (const [column, digits] of tokens.get(row) ?? []) {
        const field = parsed.fields[column];
        if (isRecord(field) && typeof field.name === "string" && idField(field.name)) row[column] = digits;
      }
    }
  }
  return parsed;
}
