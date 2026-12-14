import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";

import type { ServiceTitanConfig } from "./config.js";
import { allowedOrigin, attachAuthenticatedPrincipal, authenticated, requestUrl, sendJson } from "./http-policy.js";
import type { Logger } from "./logger.js";

interface Endpoint {
  transport: "streamable-http" | "sse";
  apiKey: string;
  config: ServiceTitanConfig;
  toolCount: number;
  logger: Logger;
}

interface HttpRequest {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  requestId: string;
}

function setCorsHeaders(res: ServerResponse, origin: string, transport: Endpoint["transport"]): void {
  if (transport === "streamable-http") res.setHeader("X-Accel-Buffering", "no");
  if (!origin) return;
  res.setHeader("Access-Control-Allow-Origin", origin);
  if (transport === "sse") {
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-api-key, Authorization");
    return;
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers",
    "Content-Type, x-api-key, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID");
  res.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id, Mcp-Protocol-Version");
}

/** Both remote transports use the same trust boundary. Only authenticated
 * requests reach the transport, which decides how to manage its sessions. */
export function createHttpServer(
  { transport, apiKey, config, toolCount, logger }: Endpoint,
  dispatch: (request: HttpRequest) => Promise<void>,
) {
  const health = {
    status: "ok",
    ...(transport === "streamable-http" && { transport }),
    tools: toolCount,
    environment: config.environment,
    readonly: config.readonlyMode,
  };

  return createServer(async (req, res) => {
    const requestId = randomUUID();
    try {
      let url: URL;
      try {
        url = requestUrl(req);
      } catch {
        return sendJson(res, 400, { error: "Invalid request URL or Host", requestId });
      }
      if (!allowedOrigin(req, config.corsOrigin)) {
        return sendJson(res, 403, { error: "Origin not permitted", requestId });
      }
      setCorsHeaders(res, config.corsOrigin, transport);
      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      logger.info(`[${requestId}] ${req.method} ${url.pathname}`);
      if (req.method === "GET" && url.pathname === "/health") return sendJson(res, 200, health);
      if (!authenticated(req, apiKey)) return sendJson(res, 401, { error: "Unauthorized", requestId });
      attachAuthenticatedPrincipal(req, config.mcpClientId ?? "api-key");
      await dispatch({ req, res, url, requestId });
    } catch (error) {
      logger.error(transport === "sse" ? "Unhandled SSE request error" : "Unhandled /mcp request error", {
        requestId, error: error instanceof Error ? error.message : String(error),
      });
      sendInternalError(res, requestId);
    }
  });
}

export function sendInternalError(res: ServerResponse, requestId: string): void {
  if (res.destroyed || res.writableEnded) return;
  if (!res.headersSent) sendJson(res, 500, { error: "Internal server error", requestId });
  else res.end();
}

const MAX_BODY_BYTES = 1_048_576;

/** An undefined result means the caller already received an error. A JSON
 * null, false, or zero is still an input for the protocol to validate. */
export async function readJsonBody(req: IncomingMessage, res: ServerResponse, requestId: string): Promise<unknown> {
  const tooLarge = () => sendJson(res, 413, { error: "Payload too large", requestId });
  if (Number(req.headers["content-length"]) > MAX_BODY_BYTES) return tooLarge();

  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    size += buffer.length;
    if (size > MAX_BODY_BYTES) return tooLarge();
    chunks.push(buffer);
  }

  const bytes = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, size);
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    sendJson(res, 400, { error: "Invalid JSON body", requestId });
  }
}
