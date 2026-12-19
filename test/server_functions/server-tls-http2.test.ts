import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { Server } from "../../src/index.js";
import { router } from "../../src/server/router/router.js";
import { runtime } from "../../src/runtime/runtime.js";

const describeBun = runtime.type === "bun" ? describe : describe.skip;

const key = readFileSync(
  new URL("../resources/tls/localhost.key", import.meta.url),
  "utf8",
);
const cert = readFileSync(
  new URL("../resources/tls/localhost.crt", import.meta.url),
  "utf8",
);

let server: Server | undefined;

afterEach(async () => {
  if (server?.isListening) {
    await server.close({ timeoutMs: 0 });
  }
  server = undefined;
  router.clearRoutes();
});

async function listenEphemeral(s: Server): Promise<void> {
  await s.waitUntilListening(0);
}

function bunPort(s: Server): number {
  const port = s.getBunServer().port;
  if (port === undefined) {
    throw new Error("Bun server is not listening");
  }
  return port;
}

async function httpsGet(port: number, path: string): Promise<Response> {
  const init = { tls: { rejectUnauthorized: false } } as RequestInit;
  return fetch(`https://127.0.0.1:${port}${path}`, init);
}

async function http2Get(
  origin: string,
  path: string,
): Promise<{ status: number; body: string }> {
  const http2 = await import("node:http2");
  return new Promise((resolve, reject) => {
    const client = http2.connect(origin, { rejectUnauthorized: false });
    client.on("error", reject);

    const req = client.request({ ":method": "GET", ":path": path });
    let status = 0;
    let body = "";
    req.on("response", (headers) => {
      status = Number(headers[":status"]);
    });
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      body += chunk;
    });
    req.on("error", reject);
    req.on("end", () => {
      client.close();
      resolve({ status, body });
    });
    req.end();
  });
}

describeBun("Bun TLS and HTTP/2 server modes", () => {
  it("serves HTTPS via httpClient: https and reports an https url", async () => {
    router.get("/ping", (_req, res) => {
      res.ok({ ok: true });
    });

    let listenUrl = "";
    server = new Server({
      host: "127.0.0.1",
      swagger: false,
      httpClient: "https",
      httpsOptions: { key, cert },
    });

    expect(server.url.startsWith("https://")).toBe(true);
    const { url } = await server.waitUntilListening(0);
    listenUrl = url;
    const port = bunPort(server);

    expect(listenUrl.startsWith("https://")).toBe(true);
    const res = await httpsGet(port, "/ping");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("serves HTTP/2 over TLS via httpClient: http2-secure", async () => {
    router.get("/h2", (_req, res) => {
      res.ok({ protocol: "h2" });
    });

    server = new Server({
      host: "127.0.0.1",
      swagger: false,
      httpClient: "http2-secure",
      httpsOptions: { key, cert },
    });
    await listenEphemeral(server);
    const port = bunPort(server);

    const h2 = await http2Get(`https://127.0.0.1:${port}`, "/h2");
    expect(h2.status).toBe(200);
    expect(JSON.parse(h2.body)).toEqual({ protocol: "h2" });

    // Clients that only speak HTTP/1.1 still get a response via ALPN fallback.
    const h1 = await httpsGet(port, "/h2");
    expect(h1.status).toBe(200);
    expect(await h1.json()).toEqual({ protocol: "h2" });
  });

  it("serves cleartext HTTP/2 via httpClient: http2", async () => {
    router.get("/h2c", (_req, res) => {
      res.ok({ protocol: "h2c" });
    });

    server = new Server({
      host: "127.0.0.1",
      swagger: false,
      httpClient: "http2",
    });
    await listenEphemeral(server);
    const port = bunPort(server);

    expect(server.url.startsWith("http://")).toBe(true);
    const h2 = await http2Get(`http://127.0.0.1:${port}`, "/h2c");
    expect(h2.status).toBe(200);
    expect(JSON.parse(h2.body)).toEqual({ protocol: "h2c" });
  });

  it("supports Bun-native tls and http2 through tapOptions.bun", async () => {
    router.get("/native", (_req, res) => {
      res.ok({ native: true });
    });

    server = new Server({
      host: "127.0.0.1",
      swagger: false,
      tapOptions: {
        bun: {
          tls: { key, cert },
          http2: true,
        },
      },
    });
    await listenEphemeral(server);
    const port = bunPort(server);

    expect(server.url.startsWith("https://")).toBe(true);
    const h2 = await http2Get(`https://127.0.0.1:${port}`, "/native");
    expect(h2.status).toBe(200);
    expect(JSON.parse(h2.body)).toEqual({ native: true });
  });

  it("still accepts the deprecated nodeHttpClient alias", async () => {
    router.get("/alias", (_req, res) => {
      res.ok({ alias: true });
    });

    server = new Server({
      host: "127.0.0.1",
      swagger: false,
      nodeHttpClient: "https",
      httpsOptions: { key, cert },
    });
    await listenEphemeral(server);
    const port = bunPort(server);

    expect(server.serverOptions.httpClient).toBe("https");
    expect(server.url.startsWith("https://")).toBe(true);
    const res = await httpsGet(port, "/alias");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ alias: true });
  });

  it("requires httpsOptions for https/http2-secure modes", () => {
    expect(
      () =>
        new Server({
          host: "127.0.0.1",
          httpClient: "https",
        } as never),
    ).toThrow("httpsOptions (key, cert) are required");
  });
});
