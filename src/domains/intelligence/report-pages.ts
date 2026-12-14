import { isRecord } from "../../json.js";
import { LABOR_HOUR_FIELDS, readReportColumns, type ReportBinding, type ReportContract } from "./report-contracts.js";

export type ReportRow = Readonly<Record<string, unknown>>;

export interface ReportExecution {
  fields: ReadonlySet<string>;
  /** A present optional column can be unusable without invalidating the required data. */
  optionalFieldWarnings: ReadonlyMap<string, string>;
  data: ReportRow[];
  page: number;
  pageSize: number;
  hasMore: boolean;
  totalCount?: number;
  complete: boolean;
  pagesFetched: number;
  binding: ReportBinding;
}

const DECIMAL_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

function isReportNumber(value: unknown): boolean {
  // A numeric prefix followed by text is not a reported amount.
  return typeof value === "string"
    ? DECIMAL_NUMBER.test(value.trim()) && Number.isFinite(Number(value))
    : Number.isFinite(value);
}

type CellValidator = (value: unknown) => boolean;

function validatorFor(contract: ReportContract, field: string): CellValidator {
  if (contract.collectionFields?.includes(field)) return () => true;
  if (field === "TechnicianId") {
    // Consumers skip unidentified rows and non-positive integer IDs.
    return value => value === null || (typeof value === "string"
      ? /^[+-]?\d+$/.test(value.trim()) && Number.isSafeInteger(Number(value))
      : Number.isSafeInteger(value));
  }
  if (contract.numericFields?.includes(field)) return isReportNumber;
  if (contract.nullableNumericFields?.includes(field)) return value => value === null || isReportNumber(value);
  if (contract.requiresBusinessUnitName && field === "Name") {
    return value => typeof value === "string" && value.trim().length > 0;
  }
  return value => value === null || typeof value === "string" || typeof value === "boolean" || Number.isFinite(value);
}

/** One execution owns its rows until the final page and totals are verified. */
export class ReportPages {
  private readonly rows: ReportRow[] = [];
  private readonly warnings = new Map<string, string>();
  private readonly fields: Set<string>;
  private responseFields?: Set<string>;
  private totalCount?: number;

  constructor(
    private readonly contract: ReportContract,
    private readonly pageSize: number,
    private readonly maxRows: number,
  ) {
    this.fields = new Set(contract.fields);
  }

  /** Returns true only if the caller must request another page. */
  append(response: unknown, page: number): boolean {
    const label = `Report ${this.contract.key} page ${page}`;
    if (!isRecord(response) || !Array.isArray(response.data)) throw new Error(`${label} returned an invalid page`);
    if (typeof response.hasMore !== "boolean") throw new Error(`${label} omitted boolean hasMore`);
    if (response.page !== undefined && response.page !== page) {
      throw new Error(`Report ${this.contract.key} returned page ${String(response.page)} while page ${page} was requested`);
    }
    if (response.pageSize !== undefined && response.pageSize !== this.pageSize) {
      throw new Error(`${label} reported pageSize ${String(response.pageSize)} instead of ${this.pageSize}`);
    }
    if (response.data.length > this.pageSize) throw new Error(`${label} returned more than ${this.pageSize} rows`);
    if (!response.data.length && (page > 1 || response.hasMore)) {
      throw new Error(`${label} returned no rows despite indicating more data`);
    }
    this.checkTotal(response.totalCount, label);
    if (this.rows.length + response.data.length > this.maxRows) {
      throw new Error(`Report ${this.contract.key} exceeded the ${this.maxRows}-row safety limit`);
    }

    const columns = readReportColumns(response.fields, label);
    this.checkFields(columns);
    this.appendRows(response.data, columns, label);
    if (response.hasMore && this.totalCount !== undefined && this.rows.length >= this.totalCount) {
      throw new Error(`${label} reported hasMore=true after reaching totalCount ${this.totalCount}`);
    }
    return response.hasMore;
  }

  private checkTotal(total: unknown, label: string): void {
    if (total == null) return;
    if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 0) {
      throw new Error(`${label} returned an invalid totalCount`);
    }
    if (this.totalCount !== undefined && this.totalCount !== total) {
      throw new Error(`${label} changed totalCount from ${this.totalCount} to ${total}`);
    }
    this.totalCount = total;
  }

  private checkFields(columns: Map<string, number>): void {
    if (!this.responseFields) {
      const missing = this.contract.fields.filter(name => !columns.has(name));
      if (missing.length) throw new Error(`Report ${this.contract.key} is missing required fields: ${missing.join(", ")}`);
      this.responseFields = new Set(columns.keys());
      for (const name of this.contract.optionalFields ?? []) {
        if (columns.has(name)) this.fields.add(name);
      }
    } else if (columns.size !== this.responseFields.size || [...this.responseFields].some(name => !columns.has(name))) {
      throw new Error(`Report ${this.contract.key} fields changed between pages`);
    }
  }

  private appendRows(data: unknown[], columns: Map<string, number>, label: string): void {
    // A page may reorder its columns. Compute indexes and validators once per
    // page, then project and validate each row in one pass.
    const selected = [...columns].filter(([name]) => this.fields.has(name)).map(([name, index]) => ({
      name, index,
      valid: validatorFor(this.contract, name),
      optional: this.contract.optionalFields?.includes(name),
      laborHour: this.contract.key === "166" && LABOR_HOUR_FIELDS.some(field => field === name),
    }));
    const hourIndexes = selected.filter(column => column.laborHour).map(column => column.index);

    for (const cells of data) {
      if (!Array.isArray(cells)) throw new Error(`${label} returned an invalid row`);
      if (cells.length !== columns.size) {
        throw new Error(`${label} returned a row with ${cells.length} cells for ${columns.size} fields`);
      }
      const row: Record<string, unknown> = {};
      for (const column of selected) {
        const value: unknown = cells[column.index];
        row[column.name] = value;
        if (column.valid(value)) continue;
        // Report 166 permits an entirely blank set of hour buckets, even if
        // pay was recorded. A partially blank row remains invalid.
        if (column.laborHour && hourIndexes.every(index => cells[index] === null)) continue;
        const warning = `${label} returned an invalid value for ${column.name}`;
        if (!column.optional) throw new Error(warning);
        if (!this.warnings.has(column.name)) this.warnings.set(column.name, warning);
      }
      this.rows.push(row);
    }
  }

  finish(binding: ReportBinding, pagesFetched: number): ReportExecution {
    if (this.totalCount !== undefined && this.rows.length !== this.totalCount) {
      throw new Error(`Report ${this.contract.key} returned ${this.rows.length} rows but totalCount was ${this.totalCount}`);
    }
    return {
      fields: this.fields, optionalFieldWarnings: this.warnings, data: this.rows,
      page: 1, pageSize: this.pageSize, hasMore: false, totalCount: this.totalCount,
      complete: this.warnings.size === 0, pagesFetched, binding,
    };
  }
}
