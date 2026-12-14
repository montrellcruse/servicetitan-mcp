import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export function benchmarkHttpTransport(url, deadline) {
  return new StreamableHTTPClientTransport(new URL(`${url}/mcp`), {
    requestInit: { headers: { 'x-api-key': 'benchmark-local-key' } },
    reconnectionOptions: { maxRetries: 0 },
    fetch(input, init) {
      // The SDK shares a signal for the session. Node 22 fetch can keep a
      // listener per call until GC. Give each fetch its own dependent signal
      // while preserving cancellation through the entire response body.
      const signals = [init?.signal, deadline].filter(Boolean);
      return fetch(input, { ...init, signal: AbortSignal.any(signals) });
    },
  });
}
