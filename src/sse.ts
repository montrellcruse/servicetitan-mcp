#!/usr/bin/env node
/**
 * SSE transport entrypoint for remote MCP access.
 *
 * Hosts the ServiceTitan MCP server over HTTP with Server-Sent Events,
 * allowing Claude Desktop (or any MCP client) to connect remotely.
 *
 * Authentication: requires x-api-key header matching ST_MCP_API_KEY env var.
 *
 * Usage:
 *   ST_MCP_API_KEY=<secret> node build/sse.js
 *
 * Endpoints:
 *   GET  /sse          → SSE stream (MCP protocol)
 *   POST /messages     → MCP message endpoint (used by SSE transport)
 *   GET  /health       → Health check (no auth required)
 */
import type { ServerResponse } from "node:http";

import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";

import { loadConfig } from "./config.js";
import { Logger } from "./logger.js";
import { prepareMcpDeployment, VERSION } from "./server.js";
import { startupErrorMessage } from "./startup-diagnostics.js";
import { sendJson } from "./http-policy.js";
import { createHttpServer, readJsonBody, sendInternalError } from "./http-server.js";

const PORT = Number(process.env.PORT ?? process.env.ST_MCP_PORT ?? 3100);
const API_KEY = process.env.ST_MCP_API_KEY ?? "";

if (!API_KEY) {
  process.stderr.write("Fatal: ST_MCP_API_KEY is required for remote access.\n");
  process.exit(1);
}

type WriteCallback = (error?: Error | null) => void;

function prepareEventStream(res: ServerResponse): void {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");

  // Flush each event while preserving both Node write overloads and backpressure.
  const write = res.write.bind(res);
  res.write = (chunk: unknown, encoding?: BufferEncoding | WriteCallback, callback?: WriteCallback) => {
    const ready = typeof encoding === "string" ? write(chunk, encoding, callback) : write(chunk, encoding ?? callback);
    if (res.socket && !res.socket.destroyed) res.socket.uncork();
    return ready;
  };
}

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = new Logger(config.logLevel, [config.clientSecret, config.appKey, API_KEY]);
  const deployment = await prepareMcpDeployment(config, { logger });
  const stats = deployment.catalog.getStats();

  // Legacy SSE supports one stream. A replacement gets a fresh MCP server
  // so late close events and old result handles stay with their own session.
  let active: { transport: SSEServerTransport; close: () => void } | undefined;

  async function openStream(res: ServerResponse, requestId: string): Promise<void> {
    active?.close();
    prepareEventStream(res);
    const { server } = deployment.createServer();
    const transport = new SSEServerTransport("/messages", res);
    const keepAlive = setInterval(() => res.write(": keepalive\n\n"), 30_000);
    const close = () => {
      if (active?.transport !== transport) return;
      active = undefined;
      clearInterval(keepAlive);
      logger.info("SSE client disconnected", { sessionId: transport.sessionId });
      void server.close().catch(error => {
        logger.warn("Failed to close SSE server on disconnect", {
          sessionId: transport.sessionId, error: error instanceof Error ? error.message : String(error),
        });
      });
    };

    active = { transport, close };
    transport.onclose = close;
    res.once("close", close);
    try {
      await server.connect(transport);
      logger.info("SSE client connected", { sessionId: transport.sessionId, requestId });
    } catch (error) {
      close();
      throw error;
    }
  }

  const httpServer = createHttpServer({
    transport: "sse", apiKey: API_KEY, config, toolCount: stats.registered, logger,
  }, async ({ req, res, url, requestId }) => {
    if (url.pathname === "/sse" && req.method === "GET") {
      req.socket.setNoDelay(true);
      return openStream(res, requestId);
    }
    if (url.pathname !== "/messages" || req.method !== "POST") {
      return sendJson(res, 404, { error: "Not found", requestId });
    }

    const sessionId = url.searchParams.get("sessionId");
    if (!sessionId) return sendJson(res, 400, { error: "Missing sessionId query parameter", requestId });
    const stream = active;
    if (sessionId !== stream?.transport.sessionId) return sendJson(res, 404, { error: "Unknown session", requestId });
    const body = await readJsonBody(req, res, requestId);
    if (body === undefined) return;
    // The client may have reconnected while a message was arriving.
    if (active !== stream) return sendJson(res, 404, { error: "Unknown session", requestId });
    try {
      await stream.transport.handlePostMessage(req, res, body);
    } catch (error) {
      logger.error("Unhandled /messages request error", {
        requestId, sessionId, error: error instanceof Error ? error.message : String(error),
      });
      sendInternalError(res, requestId);
    }
  });

  httpServer.listen(PORT, process.env.ST_MCP_HOST ?? "127.0.0.1", () => {
    logger.info(`ServiceTitan MCP Server v${VERSION}`);
    logger.info(`Transport: SSE on port ${PORT}`);
    logger.info(`Read-only: ${config.readonlyMode ? "yes" : "no"}`);
    logger.info(`CORS origin: ${config.corsOrigin}`);
    logger.info(`Tools registered: ${stats.registered}`);
    logger.info(`Connect Claude Desktop with: http://localhost:${PORT}/sse`);
  });

  const shutdown = () => {
    logger.info("Shutdown signal received, closing server...");
    active?.close();
    httpServer.close(() => {
      logger.info("HTTP server closed");
      process.exit(0);
    });
    // Force exit after 10s if connections don't drain
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

main().catch((error: unknown) => {
  const message = startupErrorMessage(error, "Check required ServiceTitan and transport configuration.");
  process.stderr.write(
    `${JSON.stringify({
      level: "error",
      ts: new Date().toISOString(),
      msg: "Fatal SSE startup error",
      error: message,
    })}\n`,
  );
  process.exit(1);
});
