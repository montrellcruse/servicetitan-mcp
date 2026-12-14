import type { ToolDefinition, ToolRegistrar } from "./registry.js";
import { z } from "./schema.js";
import { toolError, toolResult } from "./utils.js";

type ApiTool<Shape extends z.ZodRawShape> = Omit<ToolDefinition, "schema" | "handler"> & {
  schema: Shape | z.ZodObject<Shape>;
  request: (input: z.output<z.ZodObject<Shape>>) => Promise<unknown>;
};

/**
 * Standard adapter for a single API request. Pass a raw shape for MCP-validated
 * fields, or a Zod object to apply its parsing rules on direct calls as well.
 * Adapters with custom output or multiple steps can register a normal handler.
 */
export function registerApiTool<Shape extends z.ZodRawShape>(
  registry: Pick<ToolRegistrar, "register">,
  { schema, request, ...metadata }: ApiTool<Shape>,
): void {
  registry.register({
    ...metadata,
    schema: schema instanceof z.ZodObject ? schema.shape : schema,
    handler: async params => {
      const input = schema instanceof z.ZodObject ? schema.parse(params) : params as z.output<z.ZodObject<Shape>>;
      try {
        return toolResult(await request(input));
      } catch (error) {
        return toolError(error);
      }
    },
  });
}
