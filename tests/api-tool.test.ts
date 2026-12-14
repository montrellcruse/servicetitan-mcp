import { describe, expect, it, vi } from "vitest";

import { registerApiTool } from "../src/api-tool.js";
import type { ToolDefinition } from "../src/registry.js";
import { z } from "../src/schema.js";

const metadata = { name: "fixture_get", domain: "fixture", operation: "read", description: "Fixture" } as const;

function capture() {
  const tools: ToolDefinition[] = [];
  return { tools, register: (tool: ToolDefinition) => { tools.push(tool); } };
}

describe("single-request tool adapters", () => {
  it("keeps discovery metadata and applies object rules even without an SDK", async () => {
    const registry = capture();
    const schema = z.object({ id: z.number().int(), page: z.number().default(1) });
    const request = vi.fn(async (input: z.output<typeof schema>) => ({ page: input.page }));
    registerApiTool(registry, { ...metadata, schema, request });
    const [tool] = registry.tools;
    expect(tool).toMatchObject(metadata);
    expect(tool.schema).toEqual(schema.shape);
    await expect(tool.handler({ id: "7" })).rejects.toBeInstanceOf(z.ZodError);
    expect(request).not.toHaveBeenCalled();
    const result = await tool.handler({ id: 7, extra: true });
    expect(request).toHaveBeenCalledExactlyOnceWith({ id: 7, page: 1 });
    expect(result.structuredContent).toEqual({ page: 1 });
    expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
  });

  it("uses an SDK-validated shape without applying transforms twice", async () => {
    const registry = capture();
    const schema = { id: z.number().transform(id => id + 1) };
    registerApiTool(registry, { ...metadata, schema, request: async ({ id }) => ({ id }) });
    const [tool] = registry.tools;
    const validated = z.object(tool.schema).parse({ id: 41 });
    expect((await tool.handler(validated)).structuredContent).toEqual({ id: 42 });
  });

  it("returns a sanitized MCP error when request construction or upstream I/O fails", async () => {
    const registry = capture();
    const fail = () => { throw new Error("Denied Bearer synthetic-token"); };
    for (const request of [fail, async () => fail()]) {
      registerApiTool(registry, { ...metadata, schema: {}, request });
    }
    for (const tool of registry.tools) {
      const result = await tool.handler({});
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).not.toContain("synthetic-token");
      expect(result.structuredContent?.error).toMatchObject({ code: "REQUEST_FAILED" });
    }
  });
});
