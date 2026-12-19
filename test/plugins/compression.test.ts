import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { compression } from "../../src/plugins/compression/compression.js";
import { Response } from "../../src/server/http/response.js";
import type { Request } from "../../src/server/http/request.js";

describe("Compression Plugin", () => {
  it("should compress large JSON responses when gzip is supported", async () => {
    const middleware = compression({ threshold: 100, level: 6 });

    const mockReq = {
      rawHeaders: new Headers([["accept-encoding", "gzip, deflate"]]),
      method: "GET",
    } as unknown as Request;

    const res = new Response();
    await middleware(mockReq, res, async () => {
      res.json({ data: "x".repeat(2000) });
    });

    expect(res.headers["Content-Encoding"]).toBe("gzip");
    expect(res.headers["Vary"]).toBe("Accept-Encoding");
    const body = res.getBody();
    expect(body).toBeInstanceOf(Uint8Array);
  });

  it("should not compress when response is below threshold", async () => {
    const middleware = compression({ threshold: 10000, level: 6 });

    const mockReq = {
      rawHeaders: new Headers([["accept-encoding", "gzip"]]),
      method: "GET",
    } as unknown as Request;

    const res = new Response();
    await middleware(mockReq, res, async () => {
      res.json({ data: "small" });
    });

    expect(res.headers["Content-Encoding"]).toBeUndefined();
    expect(res.headers["Vary"]).toBe("Accept-Encoding");
  });

  it("should not compress when client doesn't support gzip", async () => {
    const middleware = compression({ threshold: 100, level: 6 });

    const mockReq = {
      rawHeaders: new Headers(),
      method: "GET",
    } as unknown as Request;

    const res = new Response();
    await middleware(mockReq, res, async () => {
      res.json({ data: "x".repeat(2000) });
    });

    expect(res.headers["Content-Encoding"]).toBeUndefined();
    expect(res.headers["Vary"]).toBe("Accept-Encoding");
  });

  it("should not compress when gzip is rejected via q=0", async () => {
    const middleware = compression({ threshold: 100, level: 6 });

    const mockReq = {
      rawHeaders: new Headers([["accept-encoding", "gzip;q=0, deflate"]]),
      method: "GET",
    } as unknown as Request;

    const res = new Response();
    await middleware(mockReq, res, async () => {
      res.json({ data: "x".repeat(2000) });
    });

    expect(res.headers["Content-Encoding"]).toBeUndefined();
  });

  it("should prefer Brotli when the client accepts br and gzip", async () => {
    const middleware = compression({ threshold: 100, brotliQuality: 4 });
    const payload = { data: "x".repeat(2000) };

    const mockReq = {
      rawHeaders: new Headers([["accept-encoding", "gzip, deflate, br"]]),
      method: "GET",
    } as unknown as Request;

    const res = new Response();
    await middleware(mockReq, res, async () => {
      res.json(payload);
    });

    expect(res.headers["Content-Encoding"]).toBe("br");
    expect(res.headers["Vary"]).toBe("Accept-Encoding");
    expect(Number(res.headers["Content-Length"])).toBe(
      (res.getBody() as Uint8Array).length,
    );
    expect(
      JSON.parse(brotliDecompressSync(res.getBody() as Uint8Array).toString()),
    ).toEqual(payload);
  });

  it("should fall back to gzip when Brotli is disabled", async () => {
    const middleware = compression({ threshold: 100, brotli: false });
    const payload = { data: "x".repeat(2000) };

    const mockReq = {
      rawHeaders: new Headers([["accept-encoding", "br, gzip"]]),
      method: "GET",
    } as unknown as Request;

    const res = new Response();
    await middleware(mockReq, res, async () => {
      res.json(payload);
    });

    expect(res.headers["Content-Encoding"]).toBe("gzip");
    expect(
      JSON.parse(gunzipSync(res.getBody() as Uint8Array).toString()),
    ).toEqual(payload);
  });

  it("should honor q-values when negotiating br and gzip", async () => {
    const payload = { data: "x".repeat(2000) };

    const gzipPreferred = compression({ threshold: 100 });
    const reqGzipPreferred = {
      rawHeaders: new Headers([["accept-encoding", "br;q=0.5, gzip;q=0.9"]]),
      method: "GET",
    } as unknown as Request;
    const resGzip = new Response();
    await gzipPreferred(reqGzipPreferred, resGzip, async () => {
      resGzip.json(payload);
    });
    expect(resGzip.headers["Content-Encoding"]).toBe("gzip");

    const brRejected = compression({ threshold: 100 });
    const reqBrRejected = {
      rawHeaders: new Headers([["accept-encoding", "br;q=0, gzip"]]),
      method: "GET",
    } as unknown as Request;
    const resGzipFallback = new Response();
    await brRejected(reqBrRejected, resGzipFallback, async () => {
      resGzipFallback.json(payload);
    });
    expect(resGzipFallback.headers["Content-Encoding"]).toBe("gzip");

    const wildcard = compression({ threshold: 100 });
    const reqWildcard = {
      rawHeaders: new Headers([["accept-encoding", "*"]]),
      method: "GET",
    } as unknown as Request;
    const resBr = new Response();
    await wildcard(reqWildcard, resBr, async () => {
      resBr.json(payload);
    });
    expect(resBr.headers["Content-Encoding"]).toBe("br");

    const allRejected = compression({ threshold: 100 });
    const reqRejected = {
      rawHeaders: new Headers([["accept-encoding", "br;q=0, gzip;q=0"]]),
      method: "GET",
    } as unknown as Request;
    const resNone = new Response();
    await allRejected(reqRejected, resNone, async () => {
      resNone.json(payload);
    });
    expect(resNone.headers["Content-Encoding"]).toBeUndefined();
  });

  it("should skip compression when skipFor predicate returns true", async () => {
    const middleware = compression({
      threshold: 100,
      skipFor: () => true,
    });

    const mockReq = {
      rawHeaders: new Headers([["accept-encoding", "gzip"]]),
      method: "GET",
    } as unknown as Request;

    const res = new Response();
    await middleware(mockReq, res, async () => {
      res.json({ data: "x".repeat(2000) });
    });

    expect(res.headers["Content-Encoding"]).toBeUndefined();
  });
});
