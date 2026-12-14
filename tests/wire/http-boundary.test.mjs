import assert from "node:assert/strict";
import test from "node:test";
import { API_KEY, INITIALIZE, launchHttp, rawMcp } from "./helpers.mjs";

const LIMIT = 1_048_576;
const ORIGIN = "https://client.example";
const headers = {
  "x-api-key": API_KEY,
  "content-type": "application/json",
  accept: "application/json, text/event-stream",
};

async function openStream(url) {
  const response = await fetch(`${url}/sse`, { headers, signal: AbortSignal.timeout(10_000) });
  assert.equal(response.status, 200);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let event = "";
  while (!event.includes("\n\n")) {
    const { done, value } = await reader.read();
    assert(!done, "SSE connection closed before announcing its message endpoint");
    event += value;
  }
  const endpoint = event.match(/^data: (\/messages\?sessionId=[^\s]+)$/m)?.[1];
  assert(endpoint, "SSE endpoint missing");
  return { reader, endpoint: new URL(endpoint, url) };
}

function post(endpoint, body, requestHeaders = headers) {
  return fetch(endpoint, {
    method: "POST", headers: requestHeaders, body, duplex: "half", signal: AbortSignal.timeout(5_000),
  });
}

async function expectError(response, status, message) {
  assert.equal(response.status, status);
  const payload = await response.json();
  assert.equal(payload.error, message);
  assert(payload.requestId);
}

for (const kind of ["streamable-http", "sse"]) {
  test(`built ${kind} validates access before reading a byte-bounded JSON request`, { timeout: 20_000 }, async () => {
    const runtime = await launchHttp({ ST_CORS_ORIGIN: ORIGIN }, `${kind}.js`);
    let stream;
    try {
      stream = kind === "sse" ? await openStream(runtime.url) : undefined;
      const endpoint = stream?.endpoint ?? new URL("/mcp", runtime.url);
      const preflight = await fetch(endpoint, { method: "OPTIONS", headers: { origin: ORIGIN } });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get("access-control-allow-origin"), ORIGIN);
      assert.equal(preflight.headers.get("access-control-allow-methods").includes("DELETE"), !stream);
      await expectError(await post(endpoint, "{", {}), 401, "Unauthorized");
      await expectError(await post(endpoint, "{", { ...headers, origin: "https://other.example" }), 403, "Origin not permitted");
      await expectError(await post(endpoint, "{"), 400, "Invalid JSON body");

      // Exercise both declared length and a chunked upload with no length header.
      await expectError(await post(endpoint, "é".repeat(LIMIT / 2 + 1)), 413, "Payload too large");
      const chunks = new ReadableStream({
        start(controller) {
          for (let i = 0; i < 16; i++) controller.enqueue(new Uint8Array(LIMIT / 16));
          controller.enqueue(new Uint8Array(1));
          controller.close();
        },
      });
      await expectError(await post(endpoint, chunks), 413, "Payload too large");

      const accepted = await post(endpoint, JSON.stringify(INITIALIZE).padEnd(LIMIT));
      assert.equal(accepted.status, stream ? 202 : 200);
      await accepted.arrayBuffer();
      if (!stream) {
        const id = accepted.headers.get("mcp-session-id");
        assert(id);
        const closed = await rawMcp(runtime.url, { method: "DELETE", headers: { "mcp-session-id": id } });
        assert.equal(closed.status, 200);
      }
    } finally {
      await stream?.reader.cancel();
      await runtime.stop();
    }
  });
}

test("built SSE replaces the previous stream and rejects its message address", { timeout: 20_000 }, async () => {
  const runtime = await launchHttp({}, "sse.js");
  let current;
  try {
    const previous = await openStream(runtime.url);
    current = await openStream(runtime.url);
    assert.notEqual(previous.endpoint.href, current.endpoint.href);
    assert.equal((await previous.reader.read()).done, true);
    const body = JSON.stringify(INITIALIZE);
    await expectError(await post(previous.endpoint, body), 404, "Unknown session");
    const accepted = await post(current.endpoint, body);
    assert.equal(accepted.status, 202);
    await accepted.arrayBuffer();
    assert.match((await current.reader.read()).value, /event: message/);
  } finally {
    await current?.reader.cancel();
    await runtime.stop();
  }
});
