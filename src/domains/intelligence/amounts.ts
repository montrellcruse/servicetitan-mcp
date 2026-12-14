const DECIMAL_NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

export function isFiniteDecimal(value: unknown): boolean {
  // A numeric prefix followed by text is not a reported amount.
  return typeof value === "string"
    ? DECIMAL_NUMBER.test(value.trim()) && Number.isFinite(Number(value))
    : Number.isFinite(value);
}

// An unavailable amount is not a zero. Preserve explicit zeros, credits
// and decimal strings, but do not guess when a row is missing its value.
function amount(value: unknown, source: string): number {
  if (!isFiniteDecimal(value)) throw new Error(`Invalid ${source} amount; cannot calculate a reliable total`);
  return Number(value);
}

type Row = Record<string, unknown>;

export function invoiceTotal(row: Row): number {
  return amount(row.total ?? row.amount ?? row.invoiceTotal, "invoice");
}

export function paymentAmount(row: Row): number {
  return amount(row.amount ?? row.total ?? row.paymentAmount, "payment");
}

export function estimateValue(row: Row): number {
  return amount(row.total ?? row.amount ?? row.subtotal, "estimate");
}
