import { awaitWithSignal, getRequestContext, withRequestContext } from "../../src/request-context.js";
import { describe, expect, it, vi } from "vitest";
import type { ServiceTitanClient } from "../../src/client.js";
import { executeReport, getReportContract, validateReportDefinition } from "../../src/domains/intelligence/report-executor.js";
import { toBoundaryIso } from "../../src/domains/intelligence/helpers.js";

const fields166 = ["EmployeeName", "Date", "RegularHours", "OvertimeHours", "DoubleOvertimeHours"];
const responseFields = (names = fields166) => names.map((name) => ({ name }));
const clientWith = (post: ReturnType<typeof vi.fn>) => ({ post } as unknown as ServiceTitanClient);
const params = (from: string) => [{ name: "From", value: from }, { name: "To", value: from }];

describe("intelligence report executor", () => {
  it("uses the offset on each boundary across DST changes", () => {
    expect(toBoundaryIso("2026-03-08", false, "America/New_York")).toBe("2026-03-08T05:00:00.000Z");
    expect(toBoundaryIso("2026-03-08", true, "America/New_York")).toBe("2026-03-09T03:59:59.999Z");
    expect(toBoundaryIso("2026-11-01", true, "America/New_York")).toBe("2026-11-02T04:59:59.999Z");
  });
  it("fetches every page and remaps reordered response fields by name", async () => {
    const names = [...fields166].reverse();
    const post = vi.fn()
      .mockResolvedValueOnce({ fields: responseFields(names), data: [[3, 2, 1, "2026-01-01", "Ada"]], hasMore: true, totalCount: 2 })
      .mockResolvedValueOnce({ fields: responseFields(), data: [["Lin", "2026-01-02", 4, 5, 6]], hasMore: false, totalCount: 2 });
    const result = await executeReport(clientWith(post), "166", params("2026-01-01"), undefined, { cooldownMs: 0, pageSize: 1 });
    expect(result.data).toEqual([
      { EmployeeName: "Ada", Date: "2026-01-01", RegularHours: 1, OvertimeHours: 2, DoubleOvertimeHours: 3 },
      { EmployeeName: "Lin", Date: "2026-01-02", RegularHours: 4, OvertimeHours: 5, DoubleOvertimeHours: 6 },
    ]);
    expect(result).toMatchObject({ complete: true, pagesFetched: 2, totalCount: 2 });
    expect(post).toHaveBeenNthCalledWith(2, expect.any(String), expect.any(Object), { page: 2, pageSize: 1, includeTotal: true });
  });

  it("does not collide cache entries for distinct nested parameter values", async () => {
    const post = vi.fn().mockImplementation(async (_path, body) => ({ fields: responseFields(), data: [[body.parameters[0].value, "d", 1, 0, 0]], hasMore: false, totalCount: 1 }));
    const client = clientWith(post);
    await executeReport(client, "166", params("2026-01-01"), undefined, { cooldownMs: 100, now: () => 1000, sleep: async () => {} });
    await executeReport(client, "166", params("2026-02-01"), undefined, { cooldownMs: 100, now: () => 1000, sleep: async () => {} });
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("fails the whole execution when a later page fails", async () => {
    const post = vi.fn().mockResolvedValueOnce({ fields: responseFields(), data: [["Ada", "d", 1, 0, 0]], hasMore: true, totalCount: 2 }).mockRejectedValueOnce(new Error("page down"));
    await expect(executeReport(clientWith(post), "166", params("2026-03-01"), undefined, { cooldownMs: 0 })).rejects.toThrow("page 2 failed");
  });

  it("honors cancellation while queued", async () => {
    let release!: () => void;
    const first = new Promise<void>((resolve) => { release = resolve; });
    const empty = { fields: responseFields(), data: [], hasMore: false, totalCount: 0 };
    const post = vi.fn().mockImplementationOnce(async () => { await first; return empty; }).mockResolvedValue(empty);
    const client = clientWith(post);
    const running = executeReport(client, "166", params("2026-04-01"), undefined, { cooldownMs: 0 });
    const controller = new AbortController();
    const queued = executeReport(client, "166", params("2026-05-01"), undefined, { cooldownMs: 0, signal: controller.signal });
    const third = executeReport(client, "166", params("2026-06-01"), undefined, { cooldownMs: 0 });
    controller.abort();
    await expect(queued).rejects.toThrow("cancelled");
    release();
    await running;
    await third;
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("uses tenant-specific bindings and validates required definition names", async () => {
    const post = vi.fn().mockResolvedValue({ fields: responseFields(), data: [], hasMore: false, totalCount: 0 });
    await executeReport(clientWith(post), "166", params("2026-06-01"), { "166": { category: "custom", reportId: 9001 } }, { cooldownMs: 0 });
    expect(post.mock.calls[0][0]).toContain("/custom/reports/9001/data");
    expect(validateReportDefinition(getReportContract("166"), { parameters: [{name:"From"},{name:"To"}], fields: responseFields([...fields166, "OptionalPay"]) })).toEqual([]);
    expect(validateReportDefinition(getReportContract("162"), {
      parameters: [{ name: "DateType", dataType: "String" }, { name: "From" }, { name: "To" }],
      fields: getReportContract("162").fields.map((name) => ({ name })),
    })).toContain("parameter DateType has type String; expected Number");
  });

  it("checks required scalar parameters against array metadata", () => {
    const contract = getReportContract("162");
    const errors = validateReportDefinition(contract, {
      parameters: [
        { name: "DateType", dataType: "Number", isArray: true },
        { name: "From" },
        { name: "To", isArray: false },
        { name: "OptionalFilter", isArray: true },
      ],
      fields: contract.fields.map((name) => ({ name })),
    });
    expect(errors).toEqual(["parameter DateType expects an array where a scalar is required"]);
  });

  it("does not cache an hours-only result when the exposed GrossPay is invalid", async () => {
    const fields = responseFields([...fields166, "GrossPay"]);
    const post = vi.fn()
      .mockResolvedValueOnce({ fields, data: [["Ada", "d", 8, 0, 0, null]], hasMore: false })
      .mockResolvedValueOnce({ fields, data: [["Ada", "d", 8, 0, 0, 160]], hasMore: false });
    const client = clientWith(post);
    const run = () => executeReport(client, "166", params("2026-07-01"), undefined, {
      cooldownMs: 100, now: () => 1000, sleep: async () => {},
    });
    const hoursOnly = await run();
    expect(hoursOnly.data[0]?.RegularHours).toBe(8);
    expect(hoursOnly.complete).toBe(false);
    const complete = await run();
    expect(complete.data[0]?.GrossPay).toBe(160);
    expect(complete.complete).toBe(true);
    expect(await run()).toBe(complete);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("preserves a verified optional GrossPay column and rejects malformed rows", async () => {
    const names = [...fields166, "GrossPay"];
    const good = vi.fn().mockResolvedValue({ fields: responseFields(names), data: [["Ada", "d", 1, 0, 0, 125]], hasMore: false, totalCount: 1 });
    const result = await executeReport(clientWith(good), "166", params("2026-07-01"), undefined, { cooldownMs: 0 });
    expect(result.fields.has("GrossPay")).toBe(true);
    expect(result.data[0]?.GrossPay).toBe(125);

    const malformed = vi.fn().mockResolvedValue({ fields: responseFields(names), data: [["Ada", "d", 1]], hasMore: false, totalCount: 1 });
    await expect(executeReport(clientWith(malformed), "166", params("2026-07-01"), undefined, { cooldownMs: 0 })).rejects.toThrow("cells");
  });
});

describe("per-report scheduling", () => {
  const empty = { fields: responseFields(), data: [], hasMore: false, totalCount: 0 };

  it("joins a matching in-flight execution even when another range is ahead in the queue", async () => {
    let time = 1000;
    const starts: number[] = [];
    const post = vi.fn(async () => {
      starts.push(time);
      return empty;
    });
    const client = clientWith(post);
    const run = (day: string) => executeReport(client, "166", params(day), undefined, {
      cooldownMs: 100, now: () => time, sleep: async ms => { time += ms; },
    });
    const [first, other, duplicate] = await Promise.all([run("2026-01-01"), run("2026-01-02"), run("2026-01-01")]);
    expect(starts).toEqual([1000, 1100]);
    expect(duplicate).toBe(first);
    expect(other).not.toBe(first);
  });

  it("detaches a cancelled waiter without cancelling a report another request still needs", async () => {
    const started = Promise.withResolvers<AbortSignal | undefined>();
    const release = Promise.withResolvers<void>();
    const post = vi.fn(async () => {
      const { signal } = getRequestContext();
      started.resolve(signal);
      await awaitWithSignal(release.promise, signal);
      return empty;
    });
    const client = clientWith(post);
    const run = (signal: AbortSignal) => withRequestContext({ signal }, () =>
      executeReport(client, "166", params("2026-02-01"), undefined, { cooldownMs: 0 }));
    const first = new AbortController();
    const cancelled = run(first.signal);
    const retained = run(new AbortController().signal);
    const upstream = await started.promise;
    first.abort();
    try {
      await expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
      expect(upstream?.aborted).toBe(false);
    } finally {
      release.resolve();
    }
    await expect(retained).resolves.toMatchObject({ complete: true });
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("aborts abandoned work, skips stale results and honors cancellation on warm hits", async () => {
    const started = Promise.withResolvers<AbortSignal | undefined>();
    const release = Promise.withResolvers<void>();
    const post = vi.fn().mockImplementationOnce(async () => {
      started.resolve(getRequestContext().signal);
      await release.promise;
      return empty;
    }).mockResolvedValue(empty);
    const client = clientWith(post);
    const run = (signal?: AbortSignal) => executeReport(client, "166", params("2026-03-01"), undefined, {
      cooldownMs: 100, now: () => 2000, sleep: async () => {}, signal,
    });
    const controller = new AbortController();
    const pending = run(controller.signal);
    const upstream = await started.promise;
    controller.abort();
    release.resolve();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(upstream?.aborted).toBe(true);
    await expect(run()).resolves.toMatchObject({ complete: true });
    await expect(run(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(post).toHaveBeenCalledTimes(2);
  });

  it.each([
    { declared: true, attempts: 1 },
    { declared: false, attempts: 14 },
  ])("stops before an impossible cooldown with declared total $declared and never caches partial rows", async ({ declared, attempts }) => {
    let time = 0;
    let total = 15;
    const starts: number[] = [];
    const post = vi.fn(async (_path, _body, { page }) => {
      starts.push(time);
      return {
        fields: responseFields(), data: [["Ada", "d", 1, 0, 0]], page,
        hasMore: page < total, totalCount: declared ? total : null,
      };
    });
    const client = clientWith(post);
    const run = () => withRequestContext({ deadlineAt: time + 900_000 }, () =>
      executeReport(client, "166", params("2026-02-01"), undefined, {
        pageSize: 1, cooldownMs: 65_000, now: () => time, sleep: async ms => { time += ms; },
      }));
    await expect(run()).rejects.toThrow(/Report 166.*deadline.*narrow.*ST_TOOL_TIMEOUT_MS/i);
    expect(starts).toEqual(Array.from({ length: attempts }, (_, i) => i * 65_000));
    expect(time).toBe((attempts - 1) * 65_000);

    // Let the prior start's cooldown elapse. A complete 14-page retry fits.
    time += 65_000;
    total = 14;
    const recovered = await run();
    expect(recovered.data).toHaveLength(14);
    expect(await run()).toBe(recovered);
    expect(starts).toHaveLength(attempts + 14);
  });

  it("rejects only the waiter whose deadline cannot fit the shared next page", async () => {
    let time = 100;
    const post = vi.fn(async (_path, _body, { page }) => ({
      fields: responseFields(), data: [["Ada", "d", 1, 0, 0]], page, hasMore: page === 1, totalCount: 2,
    }));
    const client = clientWith(post);
    const run = (deadlineAt: number) => withRequestContext({ deadlineAt }, () =>
      executeReport(client, "166", params("2026-02-01"), undefined, {
        pageSize: 1, cooldownMs: 100, now: () => time, sleep: async ms => { time += ms; },
      }));
    const [short, long] = await Promise.allSettled([run(200), run(500)]);
    expect(short).toMatchObject({ status: "rejected", reason: expect.objectContaining({ message: expect.stringContaining("deadline") }) });
    expect(long).toMatchObject({ status: "fulfilled", value: { pagesFetched: 2 } });
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("checks a late joiner against the active cooldown without interrupting a longer wait", async () => {
    let time = 0;
    const sleeping = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const post = vi.fn(async (_path, _body, { page }) => ({
      fields: responseFields(), data: [["Ada", "d", 1, 0, 0]], page, hasMore: page === 1,
    }));
    const client = clientWith(post);
    const run = (deadlineAt: number) => withRequestContext({ deadlineAt }, () =>
      executeReport(client, "166", params("2026-02-01"), undefined, {
        cooldownMs: 100, now: () => time,
        sleep: async ms => { sleeping.resolve(); await release.promise; time += ms; },
      }));
    const long = run(500);
    await sleeping.promise;
    const short = run(90);
    try {
      const nextTurn = new Promise<void>(resolve => setImmediate(resolve));
      await expect(Promise.race([short, nextTurn])).rejects.toThrow(/deadline/);
    } finally {
      release.resolve();
    }
    expect((await long).pagesFetched).toBe(2);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("includes a prior range's cooldown without consuming a rejected start", async () => {
    let time = 0;
    const post = vi.fn().mockResolvedValue(empty);
    const client = clientWith(post);
    const run = (date: string, deadlineAt: number) => withRequestContext({ deadlineAt }, () =>
      executeReport(client, "166", params(date), undefined, {
        cooldownMs: 100, now: () => time, sleep: async ms => { time += ms; },
      }));
    await run("2026-02-01", 500);
    await expect(run("2026-02-02", 99)).rejects.toThrow(/deadline/);
    expect(time).toBe(0);
    await run("2026-02-02", 500);
    expect(time).toBe(100);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("spaces every page and starts a later request only after its predecessor finishes", async () => {
    let time = 0;
    const starts: number[] = [];
    const post = vi.fn(async (_path, _body, { page }) => {
      starts.push(time);
      return { fields: responseFields(), data: [["Ada", "d", 1, 2, 3]], page, hasMore: page === 1 };
    });
    const client = clientWith(post);
    const run = (day: string) => executeReport(client, "166", params(day), undefined, {
      cooldownMs: 100, now: () => time, sleep: async ms => { time += ms; },
    });
    await Promise.all([run("2026-04-01"), run("2026-04-02")]);
    expect(starts).toEqual([0, 100, 200, 300]);
    expect(post.mock.calls.map(([, , query]) => query.page)).toEqual([1, 2, 1, 2]);
  });
});
