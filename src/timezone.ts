// Intl formatters are expensive to construct. Cache the formatter, never an
// offset: even the two ends of a single calendar day can have different offsets.
const formatters = new Map<string, Intl.DateTimeFormat>();
const MAX_TIMEZONES = 32;

function formatterFor(timezone: string): Intl.DateTimeFormat {
  const cached = formatters.get(timezone);
  if (cached) return cached;

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  if (formatters.size >= MAX_TIMEZONES) formatters.delete(formatters.keys().next().value!);
  formatters.set(timezone, formatter);
  return formatter;
}

export function localTimeParts(date: Date, timezone: string): Record<string, string> {
  const parts: Record<string, string> = {};
  for (const { type, value } of formatterFor(timezone).formatToParts(date)) {
    if (type !== "literal") parts[type] = value;
  }
  return parts;
}

function offsetMs(date: Date, parts: Record<string, string>): number {
  const localAsUtc = Date.UTC(
    Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour), Number(parts.minute), Number(parts.second), date.getUTCMilliseconds(),
  );
  return localAsUtc - date.getTime();
}

export function getTimezoneOffsetMs(timezone: string, date: Date): number {
  return timezone === "UTC" ? 0 : offsetMs(date, localTimeParts(date, timezone));
}

export function localTimestamp(iso: string, timezone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;

  const parts = localTimeParts(date, timezone);
  if (parts.year.length !== 4) return iso;
  const minutes = Math.round(offsetMs(date, parts) / 60_000);
  const sign = minutes >= 0 ? "+" : "-";
  const hours = String(Math.floor(Math.abs(minutes) / 60)).padStart(2, "0");
  const remainder = String(Math.abs(minutes) % 60).padStart(2, "0");
  // ServiceTitan can return more precision than a JavaScript Date stores.
  const fraction = /\.(\d+)/.exec(iso)?.[1] ?? "000";
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}.${fraction}${sign}${hours}:${remainder}`;
}
