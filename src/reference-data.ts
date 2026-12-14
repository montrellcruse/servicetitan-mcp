export type GenericRecord = Record<string, unknown>;
export const REFERENCE_TYPES = ["technicians", "business-units", "payment-types", "membership-types"] as const;
export type ReferenceType = typeof REFERENCE_TYPES[number];

export interface SummaryItem {
  id: number;
  name: string;
  active: boolean;
}

export function referenceId(record: GenericRecord): number | undefined {
  const raw = record.id ?? record.technicianId ?? record.businessUnitId ?? record.paymentTypeId ?? record.membershipTypeId;
  const id = typeof raw === "string" && /^\d+$/.test(raw.trim()) ? Number(raw) : raw;
  return typeof id === "number" && Number.isSafeInteger(id) && id >= 0 ? id : undefined;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function fullName(record: GenericRecord): string {
  return `${text(record.firstName)} ${text(record.lastName)}`.trim();
}

export function referenceName(record: GenericRecord): string | undefined {
  return text(record.name) || text(record.displayName) || text(record.fullName) || fullName(record) || undefined;
}

export function normalizedName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function technicianName(record: GenericRecord, id = referenceId(record)): string {
  return referenceName(record) || text(record.nickname)
    || (id === undefined ? "Unknown Technician" : `Technician ${id}`);
}

function searchTerms(record: GenericRecord): string[] {
  const terms = [technicianName(record), fullName(record), text(record.nickname)];
  // The full name already contains the first and last names.
  return [...new Set(terms.filter(Boolean).map(normalizedName))];
}

/** Derived data belongs to one complete snapshot and expires with its rows. */
export class ReferenceData {
  private byId?: Map<number, GenericRecord>;
  private names?: string[][];
  private summary?: SummaryItem[];

  constructor(readonly records: GenericRecord[]) {}

  private find(id: number): GenericRecord | undefined {
    if (!this.byId) {
      this.byId = new Map();
      for (const record of this.records) {
        const key = referenceId(record);
        if (key !== undefined && !this.byId.has(key)) this.byId.set(key, record);
      }
    }
    return this.byId.get(id);
  }

  technicianName(id: number): string {
    const record = this.find(id);
    return record ? technicianName(record, id) : `Technician ${id}`;
  }

  businessUnitName(id: number): string {
    const record = this.find(id);
    return (record && referenceName(record)) || `Business Unit ${id}`;
  }

  findTechnicians(query: string): GenericRecord[] {
    const names = this.names ??= this.records.map(searchTerms);
    return this.records.filter((_, index) => names[index].some(term => term.includes(query)));
  }

  lookup(search?: string): readonly SummaryItem[] {
    if (!this.summary) {
      const items: SummaryItem[] = [];
      for (const record of this.records) {
        const id = referenceId(record);
        const name = referenceName(record);
        if (id !== undefined && name) items.push({ id, name, active: record.active !== false });
      }
      this.summary = items.sort((a, b) => a.name.localeCompare(b.name));
    }
    const query = search?.trim().toLowerCase();
    return query ? this.summary.filter(item => item.name.toLowerCase().includes(query)) : this.summary;
  }
}
