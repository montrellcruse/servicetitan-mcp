import { registerApiTool } from "../../api-tool.js";
import { z } from "../../schema.js";
import type { ServiceTitanClient } from "../../client.js";
import type { ToolRegistrar } from "../../registry.js";
import { buildParams, optionalBody } from "../../utils.js";

const imageGetSchema = z.object({
  path: z.string().optional().describe("Storage path of the image to retrieve"),
});

const imageCreateSchema = z.object({
  alias: z.string().optional().describe("Image alias"),
  fileName: z.string().optional().describe("Image file name"),
  url: z.string().optional().describe("Public image URL"),
});

export function registerDispatchImageTools(
  client: ServiceTitanClient,
  registry: ToolRegistrar,
): void {
  registerApiTool(registry, {
    name: "dispatch_images_get",
    domain: "dispatch",
    operation: "read",
    description: "Request image response data for a ServiceTitan storage path. The upstream Pricebook image operation documents an HTTP 302 redirect; this wrapper returns the client-decoded response body through its standard JSON/text envelope, without exposing the redirect Location header. Supply the known path when targeting an image; use dispatch_jobs_list_attachments to discover job attachments.",
    schema: imageGetSchema,
    request: (input) => client.get("/tenant/{tenant}/images", buildParams({ path: input.path })),
  });

  registerApiTool(registry, {
    name: "dispatch_images_create",
    domain: "dispatch",
    operation: "write",
    description: "Create an image placeholder",
    schema: imageCreateSchema,
    request: (input) => client.post(
      "/tenant/{tenant}/images",
      optionalBody(input),
    ),
  });
}
