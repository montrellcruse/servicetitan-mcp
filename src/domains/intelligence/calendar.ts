import { getTimezoneOffsetMs, localTimeParts } from "../../timezone.js";

const DAY_MS = 86_400_000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_TIMEZONE = process.env.ST_TIMEZONE || "UTC";

export function formatDateInTimezone(date: Date, timezone = DEFAULT_TIMEZONE): string {
  if (timezone === "UTC") return date.toISOString().slice(0, 10);
  const { year, month, day } = localTimeParts(date, timezone);
  return `${year}-${month}-${day}`;
}

export function currentDateInTimezone(timezone = DEFAULT_TIMEZONE): string {
  return formatDateInTimezone(new Date(), timezone);
}

/** Use UTC only to do calendar arithmetic, before applying the tenant offset. */
function dateOnlyMs(value: string): number {
  const ms = DATE_ONLY.test(value) ? Date.parse(`${value}T00:00:00.000Z`) : NaN;
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value) {
    throw new Error(`Invalid date: ${value}`);
  }
  return ms;
}

function midnight(wallClockMs: number, timezone: string): number {
  if (timezone === "UTC") return wallClockMs;
  // Starting with yesterday's offset picks the first midnight in a fold.
  const offset = (ms: number) => getTimezoneOffsetMs(timezone, new Date(ms));
  const estimate = wallClockMs - offset(wallClockMs - DAY_MS);
  const resolved = wallClockMs - offset(estimate);
  if (resolved === estimate || resolved + offset(resolved) === wallClockMs) return resolved;

  // A jump over midnight has no exact solution. The two offsets bracket
  // the gap; find the first real instant on or after the requested date.
  let lo = Math.min(estimate, resolved);
  let hi = Math.max(estimate, resolved);
  while (hi - lo > 1) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (mid + offset(mid) < wallClockMs) lo = mid;
    else hi = mid;
  }
  return hi;
}

function boundary(value: string, endOfDay: boolean, timezone: string): Date {
  if (DATE_ONLY.test(value)) {
    const day = dateOnlyMs(value);
    return new Date(endOfDay ? midnight(day + DAY_MS, timezone) - 1 : midnight(day, timezone));
  }
  // Explicit timestamps already identify the requested instant.
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) throw new Error(`Invalid date: ${value}`);
  return parsed;
}

export function toBoundaryIso(value: string, endOfDay: boolean, timezone = "UTC"): string {
  return boundary(value, endOfDay, timezone).toISOString();
}

export function toDateRange(startDate: string, endDate: string, timezone = "UTC") {
  const start = boundary(startDate, false, timezone);
  const end = boundary(endDate, true, timezone);
  if (end < start) throw new Error("endDate must be on or after startDate");
  return { start, end, startIso: start.toISOString(), endIso: end.toISOString() };
}

export function toSingleDayRange(date: string, timezone = "UTC") {
  const day = dateOnlyMs(date);
  const start = new Date(midnight(day, timezone));
  const nextStart = midnight(day + DAY_MS, timezone);
  if (nextStart <= start.getTime()) throw new Error(`Invalid date: ${date} in ${timezone}`);
  const end = new Date(nextStart - 1);
  return {
    start, end, startIso: start.toISOString(), endIso: end.toISOString(),
    nextDate: new Date(day + DAY_MS).toISOString().slice(0, 10),
    nextDayStartIso: new Date(nextStart).toISOString(),
  };
}

/** The ordinal of a local calendar date is independent of its length in hours. */
function calendarDay(date: Date, timezone?: string): number {
  if (timezone && timezone !== "UTC") {
    try {
      const { year, month, day } = localTimeParts(date, timezone);
      return Date.UTC(Number(year), Number(month) - 1, Number(day)) / DAY_MS;
    } catch { /* Preserve the UTC fallback for unrecognized timezones. */ }
  }
  return Math.floor(date.getTime() / DAY_MS);
}

export function countWeekdaysInclusive(start: Date, end: Date, timezone?: string): number {
  if (!(start <= end)) return 0;
  const first = calendarDay(start, timezone);
  const count = calendarDay(end, timezone) - first + 1;
  // Every full week contributes five weekdays. Check at most six trailing days.
  let weekdays = Math.floor(count / 7) * 5;
  const firstDay = new Date(first * DAY_MS).getUTCDay();
  for (let i = 0; i < count % 7; i++) {
    const day = (firstDay + i) % 7;
    if (day !== 0 && day !== 6) weekdays++;
  }
  return weekdays;
}

export function dayDiff(from: Date, to: Date, timezone?: string): number {
  return Math.max(0, calendarDay(to, timezone) - calendarDay(from, timezone));
}

/** Pipeline records all use the same reference date. Resolve it once per call. */
export function ageInDaysAt(reference: Date, timezone?: string): (created: Date) => number {
  const end = calendarDay(reference, timezone);
  return created => Math.max(0, end - calendarDay(created, timezone));
}
