import { referenceCache } from "../../cache.js";
import type { ServiceTitanClient } from "../../client.js";
import { normalizedName, referenceId, referenceName, type GenericRecord } from "../../reference-data.js";

interface Resolution {
  id: number | undefined;
  resolvedName: string | undefined;
}

function resolveUnique(
  candidates: GenericRecord[],
  name: string,
  resource: "Business unit" | "Technician",
  field: "businessUnitId" | "technicianId",
): Resolution {
  if (!candidates.length) {
    throw new Error(`${resource} "${name}" was not found. Use intel_lookup to select a valid ${field}.`);
  }
  if (candidates.length > 1) {
    throw new Error(`${resource} name "${name}" is ambiguous. Use intel_lookup and pass ${field}.`);
  }
  const id = referenceId(candidates[0]);
  if (id === undefined) throw new Error(`${resource} "${name}" has no valid numeric ID`);
  return { id, resolvedName: referenceName(candidates[0]) };
}

export async function resolveBusinessUnitId(
  client: ServiceTitanClient,
  id: number | undefined,
  name: string | undefined,
): Promise<Resolution> {
  if (id !== undefined || !name?.trim()) return { id, resolvedName: undefined };

  const query = name.trim().toLowerCase();
  const exact: GenericRecord[] = [];
  const prefixes: GenericRecord[] = [];
  const partial: GenericRecord[] = [];
  for (const record of await referenceCache.getBusinessUnits(client)) {
    const label = referenceName(record)?.toLowerCase();
    if (label === query) exact.push(record);
    else if (label?.startsWith(query)) prefixes.push(record);
    else if (label?.includes(query)) partial.push(record);
  }
  // Ambiguity matters only at the strongest matching level.
  const matches = exact.length ? exact : prefixes.length ? prefixes : partial;
  return resolveUnique(matches, name, "Business unit", "businessUnitId");
}

export async function resolveTechnicianId(
  client: ServiceTitanClient,
  id: number | undefined,
  name: string | undefined,
): Promise<Resolution> {
  if (id !== undefined || !name?.trim()) return { id, resolvedName: undefined };

  const matches = await referenceCache.findTechniciansByName(client, name);
  const query = normalizedName(name);
  const exact = matches.filter(record => normalizedName(referenceName(record) ?? "") === query);
  return resolveUnique(exact.length ? exact : matches, name, "Technician", "technicianId");
}

/** Keep the filter ID and the explanation shown to the caller consistent. */
export async function businessUnitFilter(
  client: ServiceTitanClient,
  { businessUnitId, businessUnitName }: { businessUnitId?: number; businessUnitName?: string },
  warnings: string[],
): Promise<number | undefined> {
  const { id, resolvedName } = await resolveBusinessUnitId(client, businessUnitId, businessUnitName);
  if (businessUnitName && id === undefined) warnings.push(`Business unit "${businessUnitName}" not found. Showing all business units.`);
  if (resolvedName) warnings.push(`Resolved "${businessUnitName}" → ${resolvedName} (ID: ${id})`);
  return id;
}

export async function technicianFilter(
  client: ServiceTitanClient,
  { technicianId, technicianName }: { technicianId?: number; technicianName?: string },
  warnings: string[],
): Promise<number | undefined> {
  const { id, resolvedName } = await resolveTechnicianId(client, technicianId, technicianName);
  if (technicianName && id === undefined) warnings.push(`Technician "${technicianName}" not found. Showing all technicians.`);
  if (resolvedName) warnings.push(`Resolved "${technicianName}" → ${resolvedName} (ID: ${id})`);
  return id;
}
