import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  CACHE_STATUS_HEADER,
  CacheStatus,
  DEFAULT_CACHE_OPTIONS,
} from "../../src/cache/cache.constants.js";
import { initCacheService } from "../../src/cache/cache.registry.js";
import { MemoryCacheProvider } from "../../src/cache/providers/memory_cache_provider.js";
import type { MockServer } from "../../src/mock/mock_server.js";
import { Server } from "../../src/server/server.js";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("Cache — stampede and failure paths", () => {
  let mockServer: MockServer;
  let calls = 0;

  beforeAll(() => {
    initCacheService(new MemoryCacheProvider(), { ...DEFAULT_CACHE_OPTIONS });

    const server = new Server({ port: 4105, host: "localhost" });
    mockServer = server.getMockServer();

    server.router.get(
      "/resilience/slow",
      { cache: { ttl: 60 } },
      async (_req, res) => {
        calls++;
        await sleep(80);
        res.json({ ok: true });
      },
    );

    // Always throws: the only variable is how many times the chain runs it.
    server.router.get(
      "/resilience/throws",
      { cache: { ttl: 60 } },
      (_req, _res) => {
        calls++;
        throw new Error("boom");
      },
    );

    // A broken key extractor must only disable caching, not the endpoint.
    server.router.get(
      "/resilience/broken-key",
      {
        cache: {
          ttl: 60,
          include: {
            fromRequest: () => {
              throw new Error("bad key");
            },
          },
        },
      },
      (_req, res) => {
        calls++;
        res.json({ ok: true });
      },
    );

    // Production wiring: the error handler turns a thrown handler into a 500.
    server.setErrorHandler(async (_req, res) => {
      res.status(500).json({ error: "boom" });
    });
  });

  beforeEach(() => {
    calls = 0;
  });

  it("runs the handler once under a cold-key stampede", async () => {
    const responses = await Promise.all(
      Array.from({ length: 6 }, () => mockServer.get("/resilience/slow")),
    );

    expect(calls).toBe(1);
    const statuses = responses.map((res) => res.headers()[CACHE_STATUS_HEADER]);
    expect(
      statuses.filter((status) => status === CacheStatus.Miss),
    ).toHaveLength(1);
    for (const res of responses) {
      expect(res.statusCode()).toBe(200);
      expect((res.body() as { ok: boolean }).ok).toBe(true);
    }
  });

  it("does not re-run a throwing handler and releases the lock", async () => {
    const first = await mockServer.get("/resilience/throws");
    expect(first.statusCode()).toBe(500);
    expect(calls).toBe(1);

    const started = Date.now();
    const second = await mockServer.get("/resilience/throws");
    expect(second.statusCode()).toBe(500);
    expect(calls).toBe(2);
    // The lock must be released on the throw path, not left for lockTimeout.
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("still serves the request when the key extractor throws", async () => {
    const res = await mockServer.get("/resilience/broken-key");

    expect(res.statusCode()).toBe(200);
    expect(res.headers()[CACHE_STATUS_HEADER]).toBe(CacheStatus.Bypass);
    expect(calls).toBe(1);
    expect((res.body() as { ok: boolean }).ok).toBe(true);
  });
});
