import type { Server as HttpServer, IncomingMessage } from "node:http";
import { type Http2Server } from "node:http2";
import {
  Server as HttpsServer,
  type ServerOptions as HttpsServerOptions,
} from "node:https";
import { GraphQL } from "../../graphql/graphql.js";
import type { NodeHttpClient } from "../../server/server_types.js";
import type { SyncOrAsync } from "../../type_util.js";
import type { NextFunction } from "../../server/http/next.js";
import type { Request as BaldaRequest } from "../../server/http/request.js";
import type { Response as BaldaResponse } from "../../server/http/response.js";
import type { RunTimeType } from "../runtime.js";

export type { HttpsServerOptions };

export type HttpMethod =
  "GET" | "POST" | "PUT" | "DELETE" | "PATCH" | "OPTIONS" | "HEAD" | "QUERY";

export type NodeServer = HttpServer | HttpsServer | Http2Server;

export type RuntimeServer =
  NodeServer | ReturnType<typeof Bun.serve> | ReturnType<typeof Deno.serve>;

export type RuntimeServerMap<
  T extends RunTimeType,
  H extends NodeHttpClient = "http",
> = T extends "node"
  ? H extends "https"
    ? HttpsServer
    : H extends "http2" | "http2-secure"
      ? Http2Server
      : HttpServer
  : T extends "bun"
    ? ReturnType<typeof Bun.serve>
    : T extends "deno"
      ? ReturnType<typeof Deno.serve>
      : never;

export type HttpsOptions<T extends NodeHttpClient> = T extends
  "https" | "http2-secure"
  ? {
      /** HTTPS/TLS options, required when nodeHttpClient is 'https' or 'http2-secure' */
      httpsOptions: HttpsServerOptions;
    }
  : never;

export type ServerConnectInput<H extends NodeHttpClient = NodeHttpClient> = {
  /** The port to listen on, defaults to 80 */
  port: number;
  /** The hostname to listen on, defaults to 0.0.0.0 */
  host: string;
  /** The server routes with their corresponding handler */
  routes: ServerRoute[];
  /** The options for the server tap function */
  tapOptions?: ServerTapOptions;
  /** The runtime to use for the server */
  runtime: RunTimeType;
  /** Specific runtime HTTP client mode (http, https, http2, http2-secure) */
  nodeHttpClient: H;
  /** The graphql options to apply to the server */
  graphql?: GraphQL;
} & (H extends "https" | "http2-secure" ? HttpsOptions<H> : {});

export type ServerCloseOptions = {
  /**
   * Maximum time in milliseconds to wait for open connections to drain before they are
   * forcibly closed. close() always settles within roughly this bound.
   *
   * On Node, WebSocket connections are entirely the app's own `ws` library's
   * responsibility — close its clients yourself (e.g. `wss.clients` in a `beforeClose`
   * hook) if you want a graceful, app-aware goodbye; this timeout is a generic backstop,
   * not WS-aware. On Bun (native WS support), this is the actual mechanism: an open WS
   * connection blocks close() until either it closes on its own or this timeout forces it.
   *
   * Use 0 to force-close immediately.
   * @default 10000
   */
  timeoutMs?: number;
};

export type ServerRouteMiddleware = (
  req: BaldaRequest,
  res: BaldaResponse,
  next: NextFunction,
) => SyncOrAsync;

export type ServerRouteHandler = (
  req: BaldaRequest,
  res: BaldaResponse,
  ...args: any[]
) => SyncOrAsync<any>;

export interface ServerRoute {
  /** The path for the route */
  path: string;
  /** The HTTP method for the route */
  method: HttpMethod;
  /** The handler to call when the route is requested */
  handler: ServerRouteHandler;
  /** The middleware chain to call before the handler */
  middlewares?: ServerRouteMiddleware[];
}

export type ServerListenCallback = ({
  error,
  port,
  host,
  url,
}: {
  error?: Error;
  port: number;
  host: string;
  url: string;
}) => SyncOrAsync;

/**
 * Custom bun fetch call to be used as an hook inside Bun.serve method.
 * Return a Response to fully handle the request yourself (skips balda's own
 * GraphQL/upgrade/routing); return void to let balda continue as normal.
 */
type CustomBunFetch = (
  req: BaldaRequest,
  server: Bun.Server<any>,
) => SyncOrAsync<Response | void>;

/**
 * Custom deno fetch call to be used as an hook inside Deno.serve method.
 * Return a Response to fully handle the request yourself (skips balda's own
 * GraphQL/upgrade/routing); return void to let balda continue as normal.
 */
type CustomDenoFetch = (
  ...options: Parameters<Parameters<typeof Deno.serve>[0]["handler"]>
) => SyncOrAsync<Response | void>;

/**
 * The options for the server tap function, allows you to interact with the server behavior before it is used to listen for incoming requests
 */
export type ServerTapOptionsBuilder<T extends RunTimeType> = T extends "node"
  ? (req: Omit<IncomingMessage, "url">) => Promise<void>
  : T extends "bun"
    ? Partial<Omit<Parameters<typeof Bun.serve>[0], "fetch">> & {
        fetch?: CustomBunFetch;
      }
    : T extends "deno"
      ? Partial<Omit<Parameters<typeof Deno.serve>[0], "handler">> & {
          handler?: CustomDenoFetch;
          websocket?: {
            open?: (ws: WebSocket) => void;
            message?: (ws: WebSocket, message: string) => void;
            close?: (ws: WebSocket) => void;
          };
        }
      : never;

export type BunTapOptions = ServerTapOptionsBuilder<"bun">;
export type NodeTapOptions = ServerTapOptionsBuilder<"node">;
export type DenoTapOptions = ServerTapOptionsBuilder<"deno">;
export type ServerTapOptions = {
  bun?: BunTapOptions;
  node?: NodeTapOptions;
  deno?: DenoTapOptions;
};
