import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BodyParserOptions } from "../../src/plugins/body_parser/body_parser_types.js";
import { router } from "../../src/server/router/router.js";
import { Server } from "../../src/server/server.js";

/**
 * Reproduces the "POST with Content-Type: application/json and no body"
 * scenario that used to throw "Invalid JSON syntax" because the JSON body
 * parser ran JSON.parse("") on an empty body.
 *
 * The mock server always sets content-type: application/json, even when no
 * `body` option is supplied, so `inject.post("/x")` with no options is the
 * exact reproducer for an apiJson-style client sending an empty POST.
 */
describe("bodyParser JSON - empty body handling", () => {
  beforeEach(() => {
    router.clearRoutes();
  });

  afterEach(() => {
    router.clearRoutes();
  });

  const makeServer = (jsonOptions: Record<string, unknown> = {}) =>
    new Server({
      plugins: { bodyParser: { json: jsonOptions } },
    });

  it("treats an empty-body JSON POST as {} by default (no 400)", async () => {
    const server = makeServer();

    server.router.post("/echo", (req, res) => {
      res.json({ body: req.body });
    });

    // No `body` option -> empty body, content-type: application/json.
    const res = await server.inject.post("/echo");

    expect(res.statusCode()).toBe(200);
    expect(res.body()).toEqual({ body: {} });
  });

  it("treats a whitespace-only body as empty", async () => {
    const server = makeServer();

    server.router.post("/echo", (req, res) => {
      res.json({ body: req.body });
    });

    const res = await server.inject.post("/echo", { body: "   " });

    expect(res.statusCode()).toBe(200);
    expect(res.body()).toEqual({ body: {} });
  });

  it("leaves req.body undefined when parseEmptyBodyAsObject is false", async () => {
    const server = makeServer({ parseEmptyBodyAsObject: false });

    server.router.post("/echo", (req, res) => {
      res.json({ isUndefined: req.body === undefined });
    });

    const res = await server.inject.post("/echo");

    expect(res.statusCode()).toBe(200);
    expect(res.body()).toEqual({ isUndefined: true });
  });

  it("still parses a real JSON body", async () => {
    const server = makeServer();

    server.router.post("/echo", (req, res) => {
      res.json({ body: req.body });
    });

    const res = await server.inject.post("/echo", { body: { name: "balda" } });

    expect(res.statusCode()).toBe(200);
    expect(res.body()).toEqual({ body: { name: "balda" } });
  });

  it("still rejects non-empty invalid JSON with 400 Invalid JSON syntax", async () => {
    const server = makeServer();

    server.router.post("/echo", (req, res) => {
      res.json({ body: req.body });
    });

    const res = await server.inject.post("/echo", { body: "{not json" });

    expect(res.statusCode()).toBe(400);
  });

  it("does not double-quote the invalid JSON message", async () => {
    const server = makeServer();

    server.router.post("/echo", (_req, res) => {
      res.json({ ok: true });
    });

    const res = await server.inject.post("/echo", { body: "{not json" });
    const message = (res.body() as { message: string }).message;

    expect(message).toContain(
      'JSON_NOT_VALID: "Invalid JSON syntax" is not a valid JSON',
    );
    expect(message).not.toContain('""');
  });

  it("returns the shared error shape for depth-limit violations", async () => {
    const server = makeServer({ maxDepth: 1 });

    server.router.post("/echo", (_req, res) => {
      res.json({ ok: true });
    });

    const res = await server.inject.post("/echo", { body: { a: { b: 1 } } });
    const body = res.body() as Record<string, unknown>;

    expect(res.statusCode()).toBe(413);
    expect(body).not.toHaveProperty("error");
    expect(typeof body.code).toBe("string");
    expect(String(body.message)).toContain("depth limit");
  });
});

describe("bodyParser custom content-type parsers", () => {
  beforeEach(() => {
    router.clearRoutes();
  });

  afterEach(() => {
    router.clearRoutes();
  });

  const makeServer = (custom: NonNullable<BodyParserOptions["custom"]>) =>
    new Server({
      plugins: { bodyParser: { custom } },
    });

  it("routes a custom content type to the registered parser", async () => {
    const server = makeServer({
      "application/xml": async (req, _res, next) => {
        req.body = { xml: await req.toWebApi().text() };
        req.bodyUsed = true;
        await next();
      },
    });

    server.router.post("/echo", (req, res) => {
      res.json({ body: req.body });
    });

    const res = await server.inject.post("/echo", {
      body: "<a>1</a>",
      headers: { "content-type": "application/xml" },
    });

    expect(res.statusCode()).toBe(200);
    expect(res.body()).toEqual({ body: { xml: "<a>1</a>" } });
  });

  it("matches the content type without parameters, case-insensitively", async () => {
    const server = makeServer({
      "text/csv": async (req, _res, next) => {
        req.body = (await req.toWebApi().text()).split(",");
        req.bodyUsed = true;
        await next();
      },
    });

    server.router.post("/echo", (req, res) => {
      res.json({ body: req.body });
    });

    const res = await server.inject.post("/echo", {
      body: "a,b",
      headers: { "content-type": "Text/CSV; charset=utf-8" },
    });

    expect(res.statusCode()).toBe(200);
    expect(res.body()).toEqual({ body: ["a", "b"] });
  });

  it("takes precedence over the built-in JSON parser", async () => {
    const server = makeServer({
      "application/json": async (req, _res, next) => {
        req.body = { overridden: true, raw: await req.toWebApi().text() };
        req.bodyUsed = true;
        await next();
      },
    });

    server.router.post("/echo", (req, res) => {
      res.json({ body: req.body });
    });

    const res = await server.inject.post("/echo", { body: { name: "balda" } });

    expect(res.statusCode()).toBe(200);
    expect(res.body()).toEqual({
      body: { overridden: true, raw: '{"name":"balda"}' },
    });
  });

  it("ignores content types that only resolve through the prototype chain", async () => {
    const server = makeServer({
      "application/xml": async (_req, _res, next) => {
        await next();
      },
    });

    server.router.post("/echo", (_req, res) => {
      res.json({ ok: true });
    });

    // "constructor" is truthy through Object.prototype; without the hasOwn
    // guard this request never completes because next() is never called.
    const res = await server.inject.post("/echo", {
      body: "x",
      headers: { "content-type": "constructor" },
    });

    expect(res.statusCode()).toBe(200);
    expect(res.body()).toEqual({ ok: true });
  });
});
