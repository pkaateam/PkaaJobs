// D09: a test-only loopback TCP proxy for the private recovery container.
// Drop actual bytes while keeping the client socket open; never target a
// configured product database or alter host networking/firewall rules.
import assert from "node:assert/strict";
import { createServer, createConnection } from "node:net";

export async function withPartitionProxy(config, use) {
  assert.equal(config.host, "127.0.0.1");
  assert.ok(Number.isInteger(config.port) && config.port > 1024 && config.port !== 5432);
  let mode = null;
  let dropped = { request: 0, response: 0 };
  const sockets = new Set();
  const proxy = createServer(client => {
    const backend = createConnection({ host: config.host, port: config.port });
    sockets.add(client);
    sockets.add(backend);
    const forward = (direction, target, bytes) => {
      if (mode === "both" || mode === direction) {
        dropped[direction] += bytes.length;
      } else if (!target.destroyed) {
        target.write(bytes);
      }
    };
    client.on("data", bytes => forward("request", backend, bytes));
    backend.on("data", bytes => forward("response", client, bytes));
    // During a partition an EOF is not delivered across the broken link.
    // This lets the server idle timeout, not client close, prove recovery.
    for (const [source, peer] of [[client, backend], [backend, client]]) {
      source.on("error", () => {});
      source.on("close", () => {
        sockets.delete(source);
        if (!mode) peer.destroy();
      });
      source.on("end", () => { if (!mode) peer.end(); });
    }
  });
  await new Promise((resolve, reject) => {
    proxy.once("error", reject);
    proxy.listen(0, "127.0.0.1", resolve);
  });
  try {
    const address = proxy.address();
    assert.equal(address.address, "127.0.0.1");
    return await use({
      config: { ...config, port: address.port, query_timeout: 1200 },
      partition(direction) {
        assert.ok(["both", "response"].includes(direction) && !mode);
        mode = direction;
      },
      get mode() { return mode; },
      dropped: () => ({ ...dropped })
    });
  } finally {
    // Destroy both sides before closing the listener even on a failed assertion.
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => proxy.close(resolve));
  }
}
