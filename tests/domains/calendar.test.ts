import { describe, expect, it } from "vitest";
import { ageInDaysAt, countWeekdaysInclusive, dayDiff, toDateRange, toSingleDayRange } from "../../src/domains/intelligence/calendar.js";
import { localTimestamp } from "../../src/timezone.js";

describe("tenant calendar calculations", () => {
  it.each([["2026-03-08", 23], ["2026-11-01", 25]] as const)(
    "treats %s in New York as one local day lasting %i hours", (date, hours) => {
      const timezone = "America/New_York";
      const range = toSingleDayRange(date, timezone);
      const nextStart = new Date(range.nextDayStartIso);
      expect(nextStart.getTime() - range.start.getTime()).toBe(hours * 3_600_000);
      expect(range.end.getTime()).toBe(nextStart.getTime() - 1);
      expect(dayDiff(range.start, range.end, timezone)).toBe(0);
      expect(ageInDaysAt(nextStart, timezone)(range.start)).toBe(1);
      expect(countWeekdaysInclusive(range.start, range.end, timezone)).toBe(0);
    },
  );

  it("starts at the first local instant when midnight is skipped or repeated", () => {
    const gap = toSingleDayRange("2026-09-06", "America/Santiago");
    expect(gap.startIso).toBe("2026-09-06T04:00:00.000Z");
    expect(gap.nextDayStartIso).toBe("2026-09-07T03:00:00.000Z");
    expect(toSingleDayRange("2026-09-05", "America/Santiago").nextDayStartIso).toBe(gap.startIso);
    const fold = toSingleDayRange("2026-11-01", "America/Havana");
    expect(fold.startIso).toBe("2026-11-01T04:00:00.000Z");
    expect(fold.nextDayStartIso).toBe("2026-11-02T05:00:00.000Z");
  });

  it("rejects nonexistent calendar dates rather than silently moving them to March", () => {
    expect(() => toSingleDayRange("2026-02-29")).toThrow(/Invalid date/);
    expect(() => toDateRange("2028-02-30", "2028-03-01")).toThrow(/Invalid date/);
    expect(() => toSingleDayRange("2011-12-30", "Pacific/Apia")).toThrow(/Invalid date/);
    expect(toSingleDayRange("2028-02-29").nextDate).toBe("2028-03-01");
  });

  it("preserves provider precision at a fractional-hour offset across midnight", () => {
    expect(localTimestamp("2026-03-31T19:00:00.1234567Z", "Asia/Kathmandu"))
      .toBe("2026-04-01T00:45:00.1234567+05:45");
    expect(toSingleDayRange("2026-04-01", "Asia/Kathmandu").startIso).toBe("2026-03-31T18:15:00.000Z");
  });

  it("counts complete weeks and trailing weekdays across all seven start days", () => {
    const { start } = toDateRange("2026-01-01", "2026-01-01");
    for (let weekday = 0; weekday < 7; weekday++) {
      const end = new Date(start);
      let weekdays = 0;
      for (let i = 0; i < 35; i++) {
        if (![0, 6].includes(end.getUTCDay())) weekdays++;
        expect(countWeekdaysInclusive(start, end)).toBe(weekdays);
        end.setUTCDate(end.getUTCDate() + 1);
      }
      expect(countWeekdaysInclusive(end, start)).toBe(0);
      start.setUTCDate(start.getUTCDate() + 1);
    }
  });
});
