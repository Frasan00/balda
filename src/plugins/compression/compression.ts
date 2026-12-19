import {
  brotliCompress as brotliCompressCb,
  constants as zlibConstants,
  gzip as gzipCb,
} from "node:zlib";
import { promisify } from "node:util";
import type { ServerRouteMiddleware } from "../../runtime/native_server/server_types.js";
import type { NextFunction } from "../../server/http/next.js";
import type { Request } from "../../server/http/request.js";
import type { Response } from "../../server/http/response.js";
import type {
  CompressionEncoding,
  CompressionOptions,
} from "./compression_types.js";

const gzip = promisify(gzipCb);
const brotliCompress = promisify(brotliCompressCb);

const DEFAULT_THRESHOLD = 1024; // 1KB
const DEFAULT_LEVEL = 6;
const DEFAULT_BROTLI_QUALITY = 4;

// Default compressible content types
const DEFAULT_FILTER = [
  /text\/.+/,
  /application\/json/,
  /application\/javascript/,
  /application\/xml/,
  /application\/.*\+json/,
  /application\/.*\+xml/,
];

/**
 * Compression middleware for Brotli (preferred) and gzip compression of response bodies.
 *
 * Uses async compression to avoid blocking the event loop on large payloads.
 * Always emits `Vary: Accept-Encoding` to prevent cache poisoning.
 *
 * BREACH/CRIME note: if an endpoint reflects user-controlled data in a compressed
 * response, use `skipFor` to opt that route out of compression.
 *
 * @param options Compression middleware options
 */
export const compression = (
  options?: CompressionOptions,
): ServerRouteMiddleware => {
  const threshold = options?.threshold ?? DEFAULT_THRESHOLD;
  const level = Math.max(0, Math.min(9, options?.level ?? DEFAULT_LEVEL));
  const brotliEnabled = options?.brotli ?? true;
  const brotliQuality = Math.max(
    0,
    Math.min(11, options?.brotliQuality ?? DEFAULT_BROTLI_QUALITY),
  );
  const filter = options?.filter ?? DEFAULT_FILTER;
  const skipFor = options?.skipFor;

  return async (req: Request, res: Response, next: NextFunction) => {
    // Always add Vary so caches don't serve compressed responses to clients that
    // didn't send a matching Accept-Encoding
    res.setHeader("Vary", "Accept-Encoding");

    const acceptEncoding = req.rawHeaders.get("accept-encoding") || "";
    const encoding = selectEncoding(acceptEncoding, brotliEnabled);
    if (!encoding) {
      return next();
    }

    await next();

    // After the handler chain runs, check skipFor predicate
    if (skipFor?.(req, res)) {
      return;
    }

    // getBody() runs lazy serialization (fast-json-stringify) and returns the body
    const body = res.getBody();
    if (body == null) {
      return;
    }

    const contentType = res.headers["Content-Type"];
    if (!contentType || !filter.some((p) => p.test(contentType))) {
      return;
    }

    const buffer = getBodyBuffer(body);
    if (!buffer || buffer.length < threshold) {
      return;
    }

    const compressed =
      encoding === "br"
        ? await brotliCompress(buffer, {
            params: {
              [zlibConstants.BROTLI_PARAM_QUALITY]: brotliQuality,
            },
          })
        : await gzip(buffer, { level });
    res.setHeader("Content-Encoding", encoding);
    res.setHeader("Content-Length", compressed.length.toString());
    // Replace the body with the compressed buffer; clears the lazy serializer
    res.setBodyDirect(compressed);
  };
};

/**
 * Picks the best supported encoding from an Accept-Encoding header, honoring
 * q-values (and `*`); Brotli wins ties with gzip. Returns null if none qualify.
 */
function selectEncoding(
  acceptEncoding: string,
  brotliEnabled: boolean,
): CompressionEncoding | null {
  const explicit = new Map<string, number>();
  let wildcard: number | undefined;

  for (const part of acceptEncoding.split(",")) {
    const [rawName, ...params] = part.trim().split(";");
    const name = rawName?.trim().toLowerCase();
    if (!name) continue;

    let q = 1;
    for (const param of params) {
      const [key, value] = param.trim().split("=");
      if (key?.trim().toLowerCase() !== "q") continue;
      const parsed = Number.parseFloat(value ?? "");
      q = Number.isNaN(parsed) ? 0 : parsed;
    }

    if (name === "*") {
      wildcard = Math.max(wildcard ?? 0, q);
    } else {
      explicit.set(name, Math.max(explicit.get(name) ?? 0, q));
    }
  }

  const supported: CompressionEncoding[] = brotliEnabled
    ? ["br", "gzip"]
    : ["gzip"];
  let selected: { encoding: CompressionEncoding; q: number } | null = null;

  for (const encoding of supported) {
    const q = explicit.has(encoding)
      ? explicit.get(encoding)!
      : (wildcard ?? 0);
    if (q <= 0) continue;
    if (!selected || q > selected.q) {
      selected = { encoding, q };
    }
  }

  return selected?.encoding ?? null;
}

const getBodyBuffer = (body: any): Buffer | null => {
  if (typeof body === "string") {
    return Buffer.from(body, "utf-8");
  }

  if (Buffer.isBuffer(body)) {
    return body;
  }

  if (body instanceof Uint8Array) {
    return Buffer.from(body);
  }

  if (typeof body === "object") {
    return Buffer.from(JSON.stringify(body), "utf-8");
  }

  return null;
};
