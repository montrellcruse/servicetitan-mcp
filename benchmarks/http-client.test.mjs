import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { benchmarkHttpTransport } from './http-client.mjs';

for (const cancel of ['session close', 'benchmark deadline']) {
  test(`HTTP benchmark cancels a pending fetch on ${cancel}`, { timeout: 5000 }, async t => {
    const received = Promise.withResolvers();
    const server = createServer(req => {
      req.resume();
      received.resolve(req);
      // Leave the response pending so the client must stop it.
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const deadline = new AbortController();
    const transport = benchmarkHttpTransport(`http://127.0.0.1:${server.address().port}`, deadline.signal);
    t.after(async () => {
      await transport.close();
      server.close();
      server.closeAllConnections();
    });

    await transport.start();
    const stopped = assert.rejects(
      transport.send({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      { name: 'AbortError' },
    );
    const req = await received.promise;
    assert.equal(req.url, '/mcp');
    assert.equal(req.headers['x-api-key'], 'benchmark-local-key');
    if (cancel === 'session close') await transport.close();
    else deadline.abort();
    await stopped;
  });
}
