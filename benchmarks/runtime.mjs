// Deterministic work inside the MCP server. No .env, tenant or network required.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { distribution } from "./stats.mjs";

const root = resolve(process.argv[2] ?? ".");
const temporary = await mkdtemp(join(root, ".tmp-runtime-"));
const measurements = { node: process.version, unit: "milliseconds per operation", cases: {} };

async function measure(name, iterations, operation, verify) {
  verify(await operation());
  const samples = [];
  for (let round = 0; round < 11; round++) {
    let value;
    const started = performance.now();
    for (let i = 0; i < iterations; i++) value = await operation();
    const elapsed = performance.now() - started;
    verify(value);
    if (round >= 2) samples.push(elapsed / iterations);
  }
  measurements.cases[name] = { iterations, ...distribution(samples), samples };
}

try {
  const outfile = join(temporary, "runtime.mjs");
  await build({
    stdin: {
      contents: [
        'export { resolveServiceTitanPath } from "./src/contracts/resolve-route.ts";',
        'export { toolResult, ResultDelivery } from "./src/result-delivery.ts";',
        'export { withRequestContext } from "./src/request-context.ts";',
        'export { executeReport, INTELLIGENCE_REPORT_CONTRACTS } from "./src/domains/intelligence/report-executor.ts";',
        'export { registerIntelligenceTechnicianPerformanceTool } from "./src/domains/intelligence/technician-performance.ts";',
        'export { dayDiff } from "./src/domains/intelligence/helpers.ts";',
        'export { ReferenceDataCache } from "./src/cache.ts";',
        'export { loadConfig, prepareMcpDeployment } from "./src/server.ts";',
        'export { checkCatalogReadiness } from "./src/readiness.ts";',
      ].join("\n"),
      resolveDir: root,
    },
    bundle: true, platform: "node", format: "esm", target: "node22", packages: "external",
    define: { __PACKAGE_VERSION__: '"fixture"' },
    outfile,
  });
  const runtime = await import(pathToFileURL(outfile));
  const routes = [
    ["/tenant/{tenant}/customers", "get", "/crm/v2/tenant/42/customers"],
    ["/tenant/{tenant}/jobs/7", "get", "/jpm/v2/tenant/42/jobs/7"],
    ["/tenant/{tenant}/locations/rates", "get", "/payroll/v2/tenant/42/locations/rates"],
    ["/tenant/{tenant}/report-category/accounting/reports/166/data", "post", "/reporting/v2/tenant/42/report-category/accounting/reports/166/data"],
    ["/v3/tenant/{tenant}/calls", "get", "/telecom/v3/tenant/42/calls"],
    ["/settings/v2/tenant/{tenant}/technicians", "get", "/settings/v2/tenant/42/technicians"],
  ];
  await measure("resolveSixRoutes", 500,
    () => routes.map(([path, method]) => runtime.resolveServiceTitanPath(path, "42", method)),
    paths => assert.deepEqual(paths, routes.map(([, , expected]) => expected)));

  const rows = Array.from({ length: 1000 }, (_, id) => ({
    id, name: `Customer "${id}"`, amount: id + 0.75, createdOn: new Date(Date.UTC(2026, 0, 1, 0, id)).toISOString(),
  }));
  const page = { page: 1, hasMore: false, data: rows.slice(0, 50) };
  for (const timezone of ["UTC", "America/Phoenix"]) {
    await measure(`inline50_${timezone}`, 150, () => runtime.toolResult(page, { timezone }), result => {
      assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
      assert.equal(result.structuredContent.data.length, 50);
      assert.equal(result.structuredContent.data[0].createdOn, timezone === "UTC" ? rows[0].createdOn : "2025-12-31T17:00:00.000-07:00");
    });
  }

  const resultDelivery = new runtime.ResultDelivery();
  const text = JSON.stringify({ data: rows });
  const context = { resultDelivery, maxResponseChars: 8192 };
  const store = () => runtime.withRequestContext(context, () => runtime.toolResult({ data: rows }));
  await measure("store1000", 10, store, result => assert.equal(result.structuredContent.totalChars, text.length));
  const { resultId } = store().structuredContent;
  await measure("read1000", 10, () => {
    const pieces = [];
    let offset = 0;
    do {
      const chunk = resultDelivery.read(resultId, offset, context.maxResponseChars);
      pieces.push(chunk.text);
      offset = chunk.nextOffset;
    } while (offset !== null);
    return pieces;
  }, pieces => {
    measurements.chunkCount = pieces.length;
    assert.equal(pieces.join(""), text);
  });
  resultDelivery.close();

  const dates = rows.map(row => new Date(row.createdOn));
  const asOf = new Date("2026-01-10T18:30:00Z");
  await measure("calendarAge1000", 1,
    () => dates.reduce((sum, date) => sum + runtime.dayDiff(date, asOf, "America/Phoenix"), 0),
    sum => assert.equal(sum, 9420));

  const cache = new runtime.ReferenceDataCache();
  let referenceCalls = 0;
  const referenceClient = { get: async (_path, { page }) => {
    referenceCalls++;
    return { data: rows.slice((page - 1) * 500, page * 500), hasMore: page === 1 };
  } };
  await measure("search1000", 10,
    () => cache.findTechniciansByName(referenceClient, 'customer "999"'),
    matches => {
      assert.deepEqual(matches.map(row => row.id), [999]);
      assert.equal(referenceCalls, 2);
    });

  const report = {
    fields: ["EmployeeName", "Date", "RegularHours", "OvertimeHours", "DoubleOvertimeHours"].map(name => ({ name })),
    data: rows.map(({ name }) => [name, "2026-01-01", 8, 1, 0]),
    totalCount: rows.length, hasMore: false,
  };
  const parameters = ["From", "To"].map(name => ({ name, value: "2026-01-01" }));
  const reportClient = { post: async () => report };
  await measure("report1000", 25,
    () => runtime.executeReport(reportClient, "166", parameters, undefined, { cooldownMs: 0 }),
    result => {
      assert.equal(result.data.length, rows.length);
      assert.equal(result.data.at(-1).EmployeeName, rows.at(-1).name);
      assert.equal(result.complete, true);
    });

  const technicianReports = new Map();
  for (const { key, fields } of runtime.INTELLIGENCE_REPORT_CONTRACTS) {
    if (!["168", "169", "170", "171", "173", "174"].includes(key)) continue;
    technicianReports.set(key, {
      fields: fields.map(name => ({ name })),
      data: rows.map(({ id, name }) => fields.map(field => field === "Name" ? name : id + 1)),
      totalCount: rows.length, hasMore: false,
    });
  }
  await measure("scorecards1000", 3, async () => {
    // A new synthetic client per run avoids warm report and final-result caches.
    let handler;
    let reads = 0;
    runtime.registerIntelligenceTechnicianPerformanceTool({
      async post(path) {
        reads++;
        return technicianReports.get(path.split("/").at(-2));
      },
    }, { register(tool) { handler = tool.handler; }, timezone: "UTC", reportBindings: {} });
    const result = await handler({
      startDate: "2026-01-01", endDate: "2026-01-31", includeExtendedMetrics: true, limit: 5,
    });
    return { payload: result.structuredContent, reads };
  }, ({ payload, reads }) => {
    assert.equal(reads, 6);
    assert.deepEqual(payload.technicians.map(tech => tech.id), [1000, 999, 998, 997, 996]);
    assert.equal(payload.teamAverages.revenue, 500.5);
    assert.equal(payload.teamAverages.salesFromMarketingLeads.totalSales, 500.5);
  });

  const config = runtime.loadConfig({
    ST_CLIENT_ID: "fixture", ST_CLIENT_SECRET: "fixture", ST_APP_KEY: "fixture", ST_TENANT_ID: "42",
    ST_LOG_LEVEL: "error",
  });
  const definitions = new Map(runtime.INTELLIGENCE_REPORT_CONTRACTS.map(contract => [
    String(contract.reportId),
    { fields: contract.fields.map(name => ({ name })), parameters: contract.requiredParameters.map(name => ({ name })) },
  ]));
  let calls = 0;
  const client = {
    async ensureToken() {},
    async get(path) {
      calls++;
      await delay(5);
      return definitions.get(path.split("/").at(-1)) ?? { data: [] };
    },
  };
  const deployment = await runtime.prepareMcpDeployment(config, { client });
  await measure("session", 10, async () => {
    const { registry, server } = deployment.createServer();
    await server.close();
    return registry.getStats().registered;
  }, count => assert.equal(count, 264));
  await measure("readiness_5ms", 1, () => {
    calls = 0;
    return runtime.checkCatalogReadiness(client, config, deployment.catalog);
  }, manifest => {
    assert.equal(manifest.status, "ready");
    assert.equal(manifest.reports.length, 18);
    assert.equal(manifest.modules.length, 14);
    assert.equal(calls, 31);
  });
  console.log(JSON.stringify(measurements, null, 2));
} finally {
  await rm(temporary, { recursive: true, force: true });
}
