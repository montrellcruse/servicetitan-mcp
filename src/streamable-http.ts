#!/usr/bin/env node
/**
 * Streamable HTTP transport entrypoint for remote MCP access.
 *
 * Replaces the SSE transport with the newer Streamable HTTP protocol.
 * Uses standard HTTP request/response — no proxy buffering issues.
 *
 * Authentication: requires x-api-key header matching ST_MCP_API_KEY env var.
 *
 * Usage:
 *   ST_MCP_API_KEY=<secret> node build/streamable-http.js
 *
 * Endpoints:
 *   POST /mcp         → MCP Streamable HTTP endpoint (tool calls, initialization)
 *   GET  /mcp         → SSE stream for server-initiated notifications
 *   DELETE /mcp       → Close session
 *   GET  /health      → Health check (no auth required)
 *   GET  /sse         → Legacy SSE endpoint (returns 410 Gone with deprecation notice)
 */
import { loadConfig } from "./config.js";
import { Logger } from "./logger.js";
import { prepareMcpDeployment, VERSION } from "./server.js";
import { StreamableHttpSessions } from "./streamable-http-sessions.js";
import { startupErrorMessage } from "./startup-diagnostics.js";
import { sendJson } from "./http-policy.js";
import { createHttpServer, readJsonBody } from "./http-server.js";

const PORT = Number(process.env.PORT ?? process.env.ST_MCP_PORT ?? 3100);
const API_KEY = process.env.ST_MCP_API_KEY ?? "";

if (!API_KEY) {
  process.stderr.write("Fatal: ST_MCP_API_KEY is required for remote access.\n");
  process.exit(1);
}

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = new Logger(config.logLevel, [config.clientSecret, config.appKey, API_KEY]);
  const deployment = await prepareMcpDeployment(config, { logger });
  const stats = deployment.catalog.getStats();
  const sessions = new StreamableHttpSessions(config.maxSessions ?? 32, deployment.createServer, logger);

  const httpServer = createHttpServer({
    transport: "streamable-http", apiKey: API_KEY, config, toolCount: stats.registered, logger,
  }, async ({ req, res, url, requestId }) => {
    if (url.pathname === "/sse") {
      return sendJson(res, 410, {
        error: "SSE transport deprecated. Use Streamable HTTP at POST /mcp",
        migration: "Change your MCP client config URL from /sse to /mcp",
        requestId,
      });
    }
    if (url.pathname !== "/mcp") {
      return sendJson(res, 404, { error: "Not found. MCP endpoint is at /mcp", requestId });
    }
    let body: unknown;
    if (req.method === "POST") {
      body = await readJsonBody(req, res, requestId);
      if (body === undefined) return;
    }
    await sessions.handleRequest(req, res, body, requestId);
  });
  httpServer.requestTimeout = 30_000;
  httpServer.headersTimeout = 15_000;
  httpServer.keepAliveTimeout = 5_000;

  httpServer.listen(PORT, process.env.ST_MCP_HOST ?? "127.0.0.1", () => {
    logger.info(`ServiceTitan MCP Server v${VERSION}`);
    logger.info(`Transport: Streamable HTTP on port ${PORT}`);
    logger.info(`Read-only: ${config.readonlyMode ? "yes" : "no"}`);
    logger.info(`CORS origin: ${config.corsOrigin}`);
    logger.info(`Tools registered: ${stats.registered}`);
    logger.info(`MCP endpoint: http://localhost:${PORT}/mcp`);
  });

  const shutdown = () => sessions.shutdown(httpServer, code => {
    if (code === 0) logger.info("HTTP server closed");
    process.exit(code);
  });
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((error: unknown) => {
  const message = startupErrorMessage(error, "Check required ServiceTitan and transport configuration.");
  process.stderr.write(
    `${JSON.stringify({
      level: "error",
      ts: new Date().toISOString(),
      msg: "Fatal startup error",
      error: message,
    })}\n`,
  );
  process.exit(1);
});
