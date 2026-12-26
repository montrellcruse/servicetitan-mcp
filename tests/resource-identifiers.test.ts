import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { InternalAxiosRequestConfig } from "axios";
import { describe, expect, it } from "vitest";
import { ServiceTitanClient } from "../src/client.js";
import { createMcpServer, loadConfig } from "../src/server.js";

const config = loadConfig({
  ST_CLIENT_ID: "fixture", ST_CLIENT_SECRET: "fixture", ST_APP_KEY: "fixture", ST_TENANT_ID: "42",
  ST_TOOLS: "crm_customers_get,crm_customers_list,export_customers", ST_LOG_LEVEL: "error",
});
const ids = ["9007199254740992", "9007199254740993"];
const customers = "/tenant/{tenant}/customers";
const records = '[{"id":9007199254740992,"balance":-12.75},{"id":9007199254740993,"balance":0}]';
const page = `{"data":${records},"hasMore":false}`;

function fixture(reply: (request: InternalAxiosRequestConfig) => unknown) {
  const ok = (request: InternalAxiosRequestConfig, data: unknown) => ({
    config: request, data, headers: {}, status: 200, statusText: "OK",
  });
  return new ServiceTitanClient(config, {
    authAdapter: async request => ok(request, { access_token: "fixture", expires_in: 900 }),
    adapter: async request => ok(request, reply(request)),
  });
}

describe("exact ServiceTitan response IDs", () => {
  it.each([undefined, false, true])("keeps adjacent customer IDs distinct with includeTotal=%s", async includeTotal => {
    const client = fixture(() => page);
    const params = includeTotal === undefined ? undefined : { includeTotal };
    expect(await client.get(customers, params)).toEqual({
      data: [{ id: ids[0], balance: -12.75 }, { id: ids[1], balance: 0 }], hasMore: false,
    });
  });

  it("round trips the exact path and preserves nested IDs and ID lists without converting amounts", async () => {
    const client = fixture(request => {
      expect(request.url).toBe("/crm/v2/tenant/42/customers/9007199254740993");
      return '{"id":9007199254740993,"createdById":7,"tagTypeIds":[9007199254740992,9007199254740993,8],'
        + '"customFields":[{"typeId":9223372036854775807}],"balance":9007199254740992,"amounts":[9007199254740992,1.25]}';
    });
    expect(await client.get(`${customers}/${ids[1]}`)).toEqual({
      id: ids[1], createdById: 7, tagTypeIds: [...ids, 8], customFields: [{ typeId: "9223372036854775807" }],
      balance: 9007199254740992, amounts: [9007199254740992, 1.25],
    });
  });

  it("preserves zone references that do not use an Id suffix", async () => {
    const client = fixture(() => '{"data":[{"createdBy":9007199254740993,"businessUnits":[9007199254740992,7],"technicians":[9007199254740993]}]}');
    expect(await client.get("/tenant/{tenant}/zones")).toEqual({
      data: [{ createdBy: ids[1], businessUnits: [ids[0], 7], technicians: [ids[1]] }],
    });
  });

  it("handles scalar preferred technician and named report ID columns without changing report amounts", async () => {
    const client = fixture(request => request.method === "get" ? "9007199254740993"
      : '{"data":[[9007199254740992,9007199254740993],[75,9]],"fields":[{"name":"Total"},{"name":"TechnicianId"}]}');
    expect(await client.get("/tenant/{tenant}/locations/7/preferredtechnician")).toBe(ids[1]);
    expect(await client.post("/tenant/{tenant}/report-category/technician-dashboard/reports/168/data", { parameters: [] }))
      .toMatchObject({ data: [[9007199254740992, ids[1]], [75, 9]] });
  });

  it("leaves already decoded values and non-JSON bodies alone", async () => {
    const decoded = { id: ids[1], customerId: 42 };
    expect(await fixture(() => decoded).get(customers)).toBe(decoded);
    expect(await fixture(() => "not JSON 9007199254740993").get(customers)).toBe("not JSON 9007199254740993");
  });

  it("carries export IDs through both MCP representations and a string-filtered follow-up", async () => {
    const requests: InternalAxiosRequestConfig[] = [];
    const api = fixture(request => {
      requests.push(request);
      if (request.url?.includes("/export/")) {
        return request.params.from
          ? `{"data":${records},"hasMore":false,"continueFrom":"done"}`
          : '{"data":[],"hasMore":true,"continueFrom":"0009007199254740993"}';
      }
      return page;
    });
    const { server } = await createMcpServer(config, { client: api });
    const sdk = new Client({ name: "id-fixture", version: "1" });
    const [left, right] = InMemoryTransport.createLinkedPair();
    try {
      await server.connect(right);
      await sdk.connect(left);
      const first = await sdk.callTool({ name: "export_customers", arguments: {} });
      const next = await sdk.callTool({ name: "export_customers", arguments: { from: first.structuredContent?.continueFrom } });
      expect(requests[1].params.from).toBe("0009007199254740993");
      const rows = next.structuredContent?.data as { id: string }[];
      expect(rows.map(row => row.id)).toEqual(ids);
      expect(JSON.parse((next.content as { text: string }[])[0].text)).toEqual(next.structuredContent);
      const lookup = await sdk.callTool({ name: "crm_customers_list", arguments: { ids: rows.map(row => row.id).join(",") } });
      expect(requests[2].params.ids).toBe(ids.join(","));
      expect(lookup.structuredContent?.data).toEqual(rows);
    } finally {
      await sdk.close();
      await server.close();
    }
  });

  it("does not dispatch an already rounded numeric lookup and still accepts safe numbers", async () => {
    const requested: string[] = [];
    const api = fixture(request => {
      requested.push(request.url!);
      return '{"id":7,"createdById":9007199254740993}';
    });
    const { server } = await createMcpServer(config, { client: api });
    const sdk = new Client({ name: "lookup-fixture", version: "1" });
    const [left, right] = InMemoryTransport.createLinkedPair();
    try {
      await server.connect(right);
      await sdk.connect(left);
      const get = (id: number) => sdk.callTool({ name: "crm_customers_get", arguments: { id } });
      expect((await get(Number(ids[1]))).isError).toBe(true);
      expect(requested).toEqual([]);
      expect((await get(7)).structuredContent).toEqual({ id: 7, createdById: ids[1] });
      expect(requested).toEqual(["/crm/v2/tenant/42/customers/7"]);
    } finally {
      await sdk.close();
      await server.close();
    }
  });
});
