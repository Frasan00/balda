import { createServer, type AddressInfo, type Socket } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  CACHE_STATUS_HEADER,
  CacheStatus,
  DEFAULT_CACHE_OPTIONS,
} from "../../src/cache/cache.constants.js";
import { initCacheService } from "../../src/cache/cache.registry.js";
import { RedisCacheProvider } from "../../src/cache/providers/redis_cache_provider.js";
import type { MockServer } from "../../src/mock/mock_server.js";
import { Server } from "../../src/server/server.js";

describe("Cache — Redis unreachable", () => {
  // Port 1 refuses connections: the point is that calls fail fast, not queue.
  const provider = new RedisCacheProvider({
    host: "127.0.0.1",
    port: 1,
    enableOfflineQueue: false,
  });
  let mockServer: MockServer;
  let calls = 0;

  beforeAll(() => {
    initCacheService(provider, { ...DEFAULT_CACHE_OPTIONS });

    const server = new Server({ port: 4106, host: "localhost" });
    mockServer = server.getMockServer();

    server.router.get(
      "/redis-down/items",
      { cache: { ttl: 60 } },
      (_req, res) => {
        calls++;
        res.json({ ok: true });
      },
    );
  });

  beforeEach(() => {
    calls = 0;
  });

  afterAll(async () => {
    await provider.disconnect();
  });

  it("fails a cache call instead of leaving it queued", async () => {
    const outcome = await Promise.race([
      provider.get("probe").then(
        () => "resolved",
        () => "rejected",
      ),
      new Promise((resolve) => setTimeout(() => resolve("queued"), 1000)),
    ]);

    expect(outcome).toBe("rejected");
  });

  it("serves the request uncached when Redis is unreachable", async () => {
    const res = await mockServer.get("/redis-down/items");

    expect(res.statusCode()).toBe(200);
    expect(res.headers()[CACHE_STATUS_HEADER]).toBe(CacheStatus.Miss);
    expect(calls).toBe(1);
    expect((res.body() as { ok: boolean }).ok).toBe(true);
  });

  it("times out when the server accepts but never replies", async () => {
    const sockets = new Set<Socket>();
    const silent = createServer((socket) => {
      sockets.add(socket);
      socket.on("close", () => sockets.delete(socket));
    });
    await new Promise<void>((resolve) =>
      silent.listen(0, "127.0.0.1", resolve),
    );
    const port = (silent.address() as AddressInfo).port;

    const timedOut = new RedisCacheProvider({
      host: "127.0.0.1",
      port,
      commandTimeout: 300,
    });

    try {
      await expect(timedOut.get("probe")).rejects.toThrow("Command timed out");
    } finally {
      await timedOut.disconnect();
      for (const socket of sockets) socket.destroy();
      silent.close();
    }
  });
});
