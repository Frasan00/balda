import type { Ajv } from "ajv";
import type { RequestHandler } from "express";
import type { Logger } from "pino";
import type { GraphQLOptions } from "../graphql/graphql_types.js";
import type { MockResponse } from "../mock/mock_response.js";
import type { MockServer } from "../mock/mock_server.js";
import type { MockServerOptions } from "../mock/mock_server_types.js";
import { AsyncLocalStorageContextSetters } from "../plugins/async_local_storage/async_local_storage_types.js";
import type { BodyParserOptions } from "../plugins/body_parser/body_parser_types.js";
import type { CompressionOptions } from "../plugins/compression/compression_types.js";
import type { CookieMiddlewareOptions } from "../plugins/cookie/cookie_types.js";
import type { CorsOptions } from "../plugins/cors/cors_types.js";
import type { ExpressRouter } from "../plugins/express/express_types.js";
import type { HelmetOptions } from "../plugins/helmet/helmet_types.js";
import type { LogOptions } from "../plugins/log/log_types.js";
import type { MethodOverrideOptions } from "../plugins/method_override/method_override_types.js";
import type {
  RateLimiterKeyOptions,
  StorageOptions,
} from "../plugins/rate_limiter/rate_limiter_types.js";
import type { SessionOptions } from "../plugins/session/session_types.js";
import type { StaticPluginOptions } from "../plugins/static/static_types.js";
import type { QueueConfigurationOptions } from "../queue/queue_config.js";
import type { swagger } from "../plugins/swagger/swagger.js";
import type { SwaggerRouteOptions } from "../plugins/swagger/swagger_types.js";
import type { TimeoutOptions } from "../plugins/timeout/timeout_types.js";
import type { TrustProxyOptions } from "../plugins/trust_proxy/trust_proxy_types.js";
import type {
  HttpMethod,
  HttpsOptions,
  RuntimeServerMap,
  ServerCloseOptions,
  ServerListenCallback,
  ServerRouteHandler,
  ServerRouteMiddleware,
  ServerTapOptions,
} from "../runtime/native_server/server_types.js";
import { SyncOrAsync } from "../type_util.js";
import type { NextFunction } from "./http/next.js";
import type { Request } from "./http/request.js";
import type { Response } from "./http/response.js";
import type { TypedMiddleware } from "./http/typed_middleware.js";
import type { ClientRouter } from "./router/router_type.js";
import type { RequestSchema } from "../decorators/validation/validate_types.js";
import {
  ExtractParams,
  InferBodyType,
  InferQueryType,
  InferHeadersType,
  InferResponseMap,
  ResponseBodyForStatus,
} from "./router/path_types.js";
import { nativeFs } from "../runtime/native_fs.js";
import type {
  TypedCacheRouteConfig,
  CachePluginOptions,
} from "../cache/cache.types.js";
import type { PolicyRouteConfig } from "./policy/policy_types.js";
import type { PolicyErrorHandlerOptions } from "./policy/policy_error_handler_registry.js";
import type { ValidationErrorHandlerOptions } from "./router/validation_error_handler_registry.js";

export type ServerHandlerReturnType<
  TResponseMap extends Record<number, any> = Record<number, any>,
> =
  | void
  | Promise<void>
  | ResponseBodyForStatus<TResponseMap, 200>
  | Promise<ResponseBodyForStatus<TResponseMap, 200>>;

export type ServerPluginConfig = {
  bodyParser?: BodyParserOptions;
  cors?: CorsOptions;
  static?: StaticPluginOptions;
  helmet?: HelmetOptions;
  cookie?: CookieMiddlewareOptions;
  log?: LogOptions;
  rateLimiter?: {
    keyOptions?: RateLimiterKeyOptions;
    storageOptions?: StorageOptions;
  };
  trustProxy?: TrustProxyOptions;
  timeout?: TimeoutOptions;
  session?: SessionOptions;
  methodOverride?: MethodOverrideOptions;
  compression?: CompressionOptions;
  asyncLocalStorage?: AsyncLocalStorageContextSetters;
  cache?: CachePluginOptions;
};

export type ServerPlugin =
  | ServerPluginConfig
  | readonly (ServerRouteMiddleware | TypedMiddleware<any>)[];

export type HttpClient = "http" | "http2" | "https" | "http2-secure";

/** @deprecated Use HttpClient instead. */
export type NodeHttpClient = HttpClient;

export type ServerOptions<H extends HttpClient = HttpClient> = {
  /** HTTP server mode: "http", "https", "http2", or "http2-secure" (Node.js and Bun), defaults to "http" */
  httpClient?: H;
  /** @deprecated Use httpClient instead. */
  nodeHttpClient?: H;
  /** The port to listen on, uses the PORT env if present, defaults to 80 */
  port?: number;
  /** The hostname to listen on, uses the HOST env if present, defaults to 0.0.0.0 */
  host?: string;
  /** Controller patterns to match, defaults to an empty array */
  controllerPatterns?: string[];
  /**
   * Bootstrap the background services (crons, mqtt, queues) when the server
   * listens, without the need for glob imports or manual `*.run()` calls.
   *
   * - `crons`: schedule each returned cron handle with its handler.
   * - `mqtt.connect`: MQTT broker connection options.
   * - `mqtt.subscribe`: programmatic MQTT subscriptions to register on connect.
   * - `queues.config`: queue provider configuration.
   * - `queues.run`: subscribe all registered queue handlers (including decorators).
   */
  background?: {
    crons?: Array<{
      schedule: string;
      options: import("../cron/cron.types.js").CronFactoryOptions;
      handler: () => void | Promise<void>;
    }>;
    mqtt?: {
      connect?: import("../mqtt/mqtt.types.js").MqttConnectionOptions;
      subscribe?: Array<{
        topic: string;
        handler: import("../mqtt/mqtt.types.js").MqttHandler<
          import("../mqtt/mqtt.types.js").MqttTopics
        >;
        options?: import("mqtt").IClientSubscribeOptions;
      }>;
    };
    queues?: {
      config?: QueueConfigurationOptions;
      run?: boolean;
    };
  };
  /**
   * Plugins configuration for the server. Accepts either:
   *
   * - An object with built-in plugin options (bodyParser, cors, helmet, etc.)
   * - An array of middlewares to apply globally
   *
   * Plugins/middlewares are applied in order. By default, no plugins are applied.
   *
   * @example
   * ```ts
   * // Object form - built-in plugins
   * const server = new Server({
   *   plugins: {
   *     cors: { origin: ["http://localhost:3000"] },
   *     helmet: {},
   *   },
   * });
   * ```
   *
   * @example
   * ```ts
   * // Array form - custom middlewares
   * const server = new Server({
   *   plugins: [authMiddleware, loggingMiddleware],
   * });
   * ```
   */
  plugins?: ServerPlugin;
  /** The tap options to interact with the underlying server connector before it is used to listen for incoming requests */
  tapOptions?: ServerTapOptions;
  /**
   * The swagger options to apply to the server, by default swagger plugin is applied with standard options, you can pass a boolean to enable or disable the plugin or you can pass an object to apply custom options to the plugin
   * @example
   * ```ts
   * const server = new Server({
   *   swagger: true,
   * });
   * ```
   */
  swagger?: Parameters<typeof swagger>[0] | boolean;
  /**
   * The graphql options to apply to the server, by default graphql plugin is not enabled, you can pass a boolean to enable or disable the plugin or you can pass an object to apply custom options to the plugin (when options are provided the plugin is always enabled)
   * @example
   * ```ts
   * const server = new Server({
   *   graphql: true,
   * });
   * ```
   * @example
   * ```ts
   * const server = new Server({
   *   graphql: {
   *     schema: createSchema({ typeDefs: `type Query { hello: String }`, resolvers: { Query: { hello: () => 'Hello World' } } }),
   *   },
   * });
   * ```
   */
  graphql?: GraphQLOptions;
  /**
   * Custom AJV instance to use for the server for validation, by default a global instance is used, you can pass a custom instance to use for the server validation
   * @example
   * ```ts
   * const server = new Server({
   *   ajvInstance: new Ajv(),
   * });
   * ```
   */
  ajvInstance?: Ajv;
  /**
   * Custom Pino logger instance for the server. If not provided, the default internal logger is used.
   * @example
   * ```ts
   * import pino from "pino";
   * const server = new Server({
   *   logger: pino({ level: "debug" }),
   * });
   * ```
   */
  logger?: Logger;
  /**
   * An AbortSignal to gracefully shutdown the server when aborted
   * @example
   * ```ts
   * const controller = new AbortController();
   * const server = new Server({
   *   abortSignal: controller.signal,
   * });
   *
   * await server.waitUntilListening();
   *
   * // Later: abort the server
   * controller.abort();
   * ```
   */
  abortSignal?: AbortSignal;
  /**
   * Include `stack` and `cause` in built-in error response bodies (body parser, static
   * files, 404/405, runtime fallbacks). Defaults to `false` so deployed servers never
   * leak stack traces to clients. Use `"auto"` to reproduce the legacy behaviour of
   * exposing details only when `NODE_ENV === "development"`.
   *
   * The built-in error factories are process-global, so when several `Server` instances
   * coexist the value from the most recently constructed one applies to all of them.
   * A custom `setNotFoundHandler` / `setErrorHandler` always receives the raw error.
   * @default false
   * @example
   * ```ts
   * const server = new Server({
   *   exposeErrorDetails: "auto", // legacy dev-only exposure
   * });
   * ```
   */
  exposeErrorDetails?: boolean | "auto";
} & (H extends "https" | "http2-secure" ? HttpsOptions<H> : {});

/** Internal resolved server options with all required properties */
export type ResolvedServerOptions = {
  httpClient: HttpClient;
  /** @deprecated Use httpClient instead. */
  nodeHttpClient: HttpClient;
  port: number;
  host: string;
  controllerPatterns: string[];
  plugins: ServerPlugin;
  tapOptions: ServerTapOptions;
  swagger: Parameters<typeof swagger>[0] | boolean;
  graphql?: GraphQLOptions;
  abortSignal?: AbortSignal;
  background?: NonNullable<ServerOptions["background"]>;
};

export type ServerErrorHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
  error: Error,
) => SyncOrAsync;

/**
 * A callable function with HTTP method shortcuts for injecting requests directly into the server.
 * Similar to Fastify's `inject`, it allows testing routes without network overhead.
 */
export interface InjectFunction {
  /**
   * Simulates an HTTP request without making an actual network call
   * @param method - The HTTP method (GET, POST, PUT, DELETE, PATCH)
   * @param path - The request path
   * @param options - Request options including body, headers, query params, etc.
   */
  <TResponse = any, TBody = any, TQuery extends Record<string, string> = any>(
    method: HttpMethod,
    path: string,
    options?: MockServerOptions<TBody, TQuery>,
  ): Promise<MockResponse<TResponse>>;

  /**
   * Type-safe GET request
   * @example
   * const res = await server.inject.get<UserResponse>("/users");
   */
  get<TResponse = any, TQuery extends Record<string, string> = any>(
    path: string,
    options?: Omit<
      MockServerOptions<never, TQuery>,
      "body" | "formData" | "urlencoded"
    >,
  ): Promise<MockResponse<TResponse>>;

  /**
   * Type-safe POST request
   * @example
   * const res = await server.inject.post<UserResponse, CreateUserInput>("/users", { body: { name: "John" } });
   */
  post<
    TResponse = any,
    TBody = any,
    TQuery extends Record<string, string> = any,
  >(
    path: string,
    options?: MockServerOptions<TBody, TQuery>,
  ): Promise<MockResponse<TResponse>>;

  /**
   * Type-safe PUT request
   * @example
   * const res = await server.inject.put<UserResponse>("/users/1", { body: { name: "Jane" } });
   */
  put<
    TResponse = any,
    TBody = any,
    TQuery extends Record<string, string> = any,
  >(
    path: string,
    options?: MockServerOptions<TBody, TQuery>,
  ): Promise<MockResponse<TResponse>>;

  /**
   * Type-safe PATCH request
   * @example
   * const res = await server.inject.patch<UserResponse>("/users/1", { body: { name: "Jane" } });
   */
  patch<
    TResponse = any,
    TBody = any,
    TQuery extends Record<string, string> = any,
  >(
    path: string,
    options?: MockServerOptions<TBody, TQuery>,
  ): Promise<MockResponse<TResponse>>;

  /**
   * Type-safe DELETE request
   * @example
   * const res = await server.inject.delete<DeleteResponse>("/users/1");
   */
  delete<TResponse = any, TQuery extends Record<string, string> = any>(
    path: string,
    options?: Omit<MockServerOptions<never, TQuery>, "body" | "formData">,
  ): Promise<MockResponse<TResponse>>;
}

/**
 * A Web-standard `fetch(request) => Promise<response>` handler for the server, portable to any
 * platform that hands you a Web `Request` and expects a Web `Response` back - Cloudflare Pages,
 * Vercel/Netlify functions, Deno Deploy, Supabase Edge Functions, a Service Worker, etc.
 *
 * @example
 * ```typescript
 * // Deno Deploy / Supabase Edge Functions
 * Deno.serve(server.fetch);
 *
 * // Vercel / Netlify functions
 * export default server.fetch;
 * ```
 */
export type FetchHandler = (
  request: globalThis.Request,
) => Promise<globalThis.Response>;

export interface ServerInterface {
  /**
   * Identifier for the balda server instance
   */
  _brand: "BaldaServer";
  /**
   * Whether the server is in production mode NODE_ENV is set to "production"
   */
  isProduction: boolean;
  /**
   * Whether built-in error responses include `stack` and `cause`.
   * Resolved from the `exposeErrorDetails` option; `false` unless explicitly enabled.
   */
  exposeErrorDetails: boolean;
  /**
   * Whether the server is listening for requests
   */
  isListening: boolean;
  /**
   * The url of the server
   */
  url: string;
  /**
   * The port of the server
   */
  port: number;
  /**
   * The host of the server
   */
  host: string;
  /**
   * Settings applied before server is listening, this is used to tap into the server connector for the current runtime and modify it before it is used to listen for incoming requests
   * @warning Must be used before `listen` method
   */
  tapOptions?: ServerTapOptions;
  /**
   * Server options passed to the constructor
   */
  serverOptions: ResolvedServerOptions;

  /**
   * Main singleton router instance of the server
   */
  router: ClientRouter;

  /**
   * Get the environment variables of the server using the native environment variables of the current runtime
   */
  getEnvironment: () => Record<string, string>;

  /**
   * The path to the temporary directory, you can append a path to the temporary directory to get a new path.
   * It uses the current working directory of the runtime to get the base path.
   * @example
   * ```ts
   * server.tmpPath("my-app"); // -> ${cwd}/tmp/my-app
   * ```
   */
  tmpDir: (...append: string[]) => string;

  /**
   * The filesystem module of the server, uses the native apis from the current runtime
   */
  fs: typeof nativeFs;

  /**
   * Mount an Express middleware or router at a specific path for compatibility with Express-based libraries like AdminJS
   * @param pathOrMiddleware - The path to mount at, or the Express middleware/router if mounting at root
   * @param maybeMiddleware - The Express middleware or router when path is provided
   */
  useExpress: (
    pathOrMiddleware: string | RequestHandler | ExpressRouter,
    maybeMiddleware?: RequestHandler | ExpressRouter,
  ) => void;

  /**
   * Convert an Express middleware to a Balda-compatible middleware
   * @param middleware - The Express middleware to convert
   * @returns A Balda-compatible middleware
   */
  expressMiddleware: (middleware: RequestHandler) => ServerRouteMiddleware;

  /**
   * Mount an Express router at a specific base path
   * @param basePath - The base path to mount the router at
   * @param expressRouter - The Express router to mount
   */
  mountExpressRouter: (basePath: string, expressRouter: ExpressRouter) => void;

  /**
   * Get the node server instance, you must be using node runtime to use this method based on the httpClient option passed to the server constructor (defaults to http)
   * @throws if the runtime is not node
   */
  getNodeServer: () => RuntimeServerMap<"node", HttpClient>;

  /**
   * Get the bun server instance, you must be using bun runtime to use this method
   * @throws if the runtime is not bun
   */
  getBunServer: () => RuntimeServerMap<"bun">;

  /**
   * Get the deno server instance, you must be using deno runtime to use this method
   * @throws if the runtime is not deno
   */
  getDenoServer: () => RuntimeServerMap<"deno">;

  /**
   * Embed the given key into the server instance, this is useful for embedding the server with custom context inside the server instance, you can extend the server with your own properties to type it
   * @param key - The key to embed
   * @param value - The value to embed
   * @warning There are some keys that are protected and cannot be embedded, you can find the list of protected keys in the PROTECTED_KEYS constant
   * @throws An error if the key is already defined in the server instance or if the key is protected
   * @example
   * ```typescript
   * // For better type safety, you can declare a module for the server interface
   * declare module "balda" {
   *   interface Server {
   *     myCustomProperty: string;
   *   }
   * }
   *
   * server.embed("myCustomProperty", "myCustomValue");
   * console.log(server.myCustomProperty); // Type safe if ServerInterface is extended
   * ```
   */
  embed: (key: string, value: any) => void;

  /**
   * Register a signal event listener to the server, this is useful for handling signals like SIGINT, SIGTERM, etc.
   * @param event - The signal event to listen for
   * @param cb - The callback to be called when the signal event is received
   */
  on: (event: SignalEvent, cb: () => SyncOrAsync) => void;

  /**
   * Register a signal event listener to the server, this is useful for handling signals like SIGINT, SIGTERM, etc.
   * @param event - The signal event to listen for
   * @param cb - The callback to be called when the signal event is received
   */
  once: (event: SignalEvent, cb: () => SyncOrAsync) => void;

  /**
   * Register a global middleware to be applied to all routes after the listener is bound, the middleware is applied in the order it is registered
   */
  use: (middleware: ServerRouteMiddleware | TypedMiddleware<any>) => void;

  /**
   * Set the error handler for the server. Receives the raw thrown error as its
   * fourth argument, including `stack`/`cause`, so it can log or expose details.
   * @param errorHandler - The error handler to be applied to all routes
   */
  setErrorHandler: (errorHandler?: ServerErrorHandler) => void;
  /**
   * Sets a custom handler for 404 Not Found responses.
   * If not set, the default RouteNotFoundError will be used.
   *
   * The handler receives the underlying error (a RouteNotFoundError, or a
   * MethodNotAllowedError for the 405 case) as its third argument. The raw error
   * carries `stack`/`cause`, so a handler can log or deliberately expose details
   * even when `exposeErrorDetails` is off.
   *
   * @param notFoundHandler - Optional handler to customize 404 responses
   * @example
   * server.setNotFoundHandler((req, res) => {
   *   res.status(404).json({ error: "Custom not found message" });
   * });
   * @example
   * ```ts
   * server.setNotFoundHandler((req, res, error) => {
   *   logger.warn({ err: error }, "route not found");
   *   res.status(404).json({ code: "NOT_FOUND", message: error.message });
   * });
   * ```
   */
  setNotFoundHandler: (notFoundHandler?: ServerRouteHandler) => void;
  /**
   * Set a custom handler for validation errors (body/query validation failures).
   * Replaces the default 422 response with a custom status and body shape.
   *
   * The 'map' function is required when 'schema' is provided.
   * The schema is used for Swagger documentation, 'map' transforms the error to your shape.
   *
   * @param options - Configuration object
   *
   * @example Basic usage - custom status and map
   * ```ts
   * server.setValidationErrorHandler({
   *   status: 400,
   *   map: (error, req) => ({
   *     path: req.path,
   *     errors: error.errors,
   *   }),
   * });
   * ```
   *
   * @example With schema for Swagger docs
   * ```ts
   * import { z } from "zod";
   *
   * server.setValidationErrorHandler({
   *   status: 422,
   *   schema: z.object({
   *     code: z.string(),
   *     message: z.string(),
   *     errors: z.array(z.object({
   *       field: z.string(),
   *       message: z.string(),
   *     })),
   *   }),
   *   map: (error, req) => ({
   *     code: "VALIDATION_ERROR",
   *     message: error.message,
   *     errors: error.errors.map(e => ({
   *       field: e.instancePath,
   *       message: e.message,
   *     })),
   *   }),
   * });
   * ```
   */
  setValidationErrorHandler: (options: ValidationErrorHandlerOptions) => void;
  /**
   * Set a custom handler for policy authorization failures.
   * When set, replaces the default `res.unauthorized({ error: "Unauthorized" })` response.
   *
   * @param options - Configuration object with status, schema, and map function
   *
   * @example Basic usage
   * ```ts
   * server.setPolicyErrorHandler({
   *   status: 403,
   *   map: (req) => ({
   *     code: "FORBIDDEN",
   *     message: "Access denied",
   *   }),
   * });
   * ```
   *
   * @example With schema for Swagger docs
   * ```ts
   * server.setPolicyErrorHandler({
   *   status: 401,
   *   schema: z.object({
   *     code: z.string(),
   *     message: z.string(),
   *   }),
   *   map: (req) => ({
   *     code: "UNAUTHORIZED",
   *     message: "Authentication required",
   *   }),
   * });
   * ```
   */
  setPolicyErrorHandler: (options: PolicyErrorHandlerOptions) => void;
  /**
   * Register a hook to be called after bootstrap (controllers imported, plugins applied) but before the server starts accepting requests.
   * Multiple hooks are called in the order they are registered.
   * @param hook - The hook function to call, can be sync or async
   * @example
   * ```ts
   * server.beforeStart(async () => {
   *   await connectToDatabase();
   * });
   * ```
   */
  beforeStart: (hook: ServerHook) => void;
  /**
   * Register a hook to be called before the server stops accepting requests and before any
   * connection is closed. Multiple hooks are called in the order they are registered.
   * Useful for cleanup tasks like disconnecting from databases, flushing logs, or - on Node
   * with a WebSocket library attached to `getNodeServer()` - closing connected WS clients
   * yourself for a graceful, immediate shutdown (see the WebSockets guide).
   * If a hook throws, the transport is still closed and the error is rethrown after close
   * completes.
   * @param hook - The hook function to call, can be sync or async
   * @example
   * ```ts
   * server.beforeClose(async () => {
   *   await disconnectFromDatabase();
   * });
   * ```
   */
  beforeClose: (hook: ServerHook) => void;
  /**
   * Binds the server to the port and hostname defined in the serverOptions, meant to be called only once
   * It initializes the server without blocking the event loop, you can pass a callback to be called when the server is listening
   * Use `waitUntilListening` instead if you want to wait for the server to be listening for requests before returning
   */
  listen: (cb?: ServerListenCallback) => void;
  /**
   * Binds the server to the port and hostname defined in the serverOptions, meant to be called only once
   * It initializes the server blocking the event loop, it will wait for the server to be listening for requests before returning
   * Use `listen` instead if you want to initialize the server without blocking the event loop
   */
  waitUntilListening: () => Promise<{
    port: number;
    host: string;
    url: string;
  }>;
  /**
   * Closes the server and frees the port. Always settles within roughly
   * `options.timeoutMs` (default 10s) - open connections are given that long to drain
   * before being forced closed.
   * This method is idempotent and can be called multiple times safely
   * @alias disconnect
   */
  close: (options?: ServerCloseOptions) => Promise<void>;
  /**
   * Disconnects the server and frees the port. Always settles within roughly
   * `options.timeoutMs` (default 10s) - open connections are given that long to drain
   * before being forced closed.
   * This method is idempotent and can be called multiple times safely - a call made while
   * one is already in flight awaits that same shutdown instead of starting a second one
   */
  disconnect: (options?: ServerCloseOptions) => Promise<void>;
  /**
   * Returns a mock server instance that can be used to test the server without starting it.
   * The mock server lazily bootstraps (imports controllers, applies plugins) on the first request.
   * @param options - The options for the mock server
   * @param options.controllerPatterns - Custom controller patterns to import if the mock server must not be initialized with the same controller patterns as the server
   */
  getMockServer: (
    options?: Pick<ServerOptions, "controllerPatterns">,
  ) => MockServer;
  /**
   * Inject requests directly into the server without network overhead.
   * Lazily bootstraps the server on the first call.
   * Supports both generic `inject(method, path, options)` and typed shortcuts like `inject.get()`, `inject.post()`, etc.
   *
   * @example
   * ```typescript
   * // Generic inject
   * const res = await server.inject("GET", "/users");
   *
   * // Typed shortcuts
   * const res = await server.inject.get<User[]>("/users");
   * const res = await server.inject.post<User, CreateUserInput>("/users", { body: { name: "John" } });
   * ```
   */
  inject: InjectFunction;
  /**
   * A Web-standard `fetch(request) => Promise<response>` handler for the server. Portable to any
   * platform that hands you a Web `Request` and expects a Web `Response` back - Cloudflare Pages,
   * Vercel/Netlify functions, Deno Deploy, Supabase Edge Functions, a Service Worker, etc.
   * Lazily bootstraps the server on the first call, same as `inject()`.
   *
   * Does not handle WebSocket upgrades - those need the underlying platform's native upgrade
   * mechanism, which only exists once the server is actually `listen()`-ing.
   *
   * @example
   * ```typescript
   * // Deno Deploy / Supabase Edge Functions
   * Deno.serve(server.fetch);
   *
   * // Vercel / Netlify functions
   * export default server.fetch;
   * ```
   */
  fetch: FetchHandler;
  /**
   * Ensures the server is bootstrapped (controllers imported, plugins applied).
   * This is called lazily by `inject()` and `MockServer.request()`, but can be called explicitly to pre-bootstrap.
   * This method is idempotent — subsequent calls after the first have no effect.
   * @param options - Optional controller patterns to import
   */
  ensureBootstrapped: (
    options?: Pick<ServerOptions, "controllerPatterns">,
  ) => Promise<void>;
  /**
   * Exit current runtime process with the given code based on the current runtime
   * @param code - The code to exit with, defaults to 0
   * @example
   * ```typescript
   * server.exit(1); // If node process.exit(1) is called
   * server.exit(); // If deno Deno.exit(0) is called
   * ```
   */
  exit: (code?: number) => void;
}

export type StandardMethodOptions<
  TResponses extends Record<number, RequestSchema> = Record<
    number,
    RequestSchema
  >,
  TBody extends RequestSchema | unknown = unknown,
  TQuery extends RequestSchema | unknown = unknown,
  THeaders extends RequestSchema | unknown = unknown,
  TPath extends string = string,
  TAll extends RequestSchema | unknown = unknown,
  TMiddlewares extends readonly TypedMiddleware<any>[] =
    readonly TypedMiddleware<any>[],
> = {
  middlewares?: TMiddlewares | TypedMiddleware<any>;
  body?: TBody;
  query?: TQuery;
  headers?: THeaders;
  all?: TAll;
  responses?: TResponses;
  swagger?: SwaggerRouteOptions;
  /** Cache configuration for this route. Requires cache to be initialized via initCacheService(). */
  cache?: TypedCacheRouteConfig<TBody, TQuery, TPath>;
  /** Policy configuration for this route. Accepts a single policy or an array of policies. */
  policy?: PolicyRouteConfig | PolicyRouteConfig[];
};

/**
 * Options for routes that don't allow request body (GET, DELETE).
 * Excludes 'body' and 'all' validation options per HTTP specification.
 */
export type BodylessMethodOptions<
  TResponses extends Record<number, RequestSchema> = Record<
    number,
    RequestSchema
  >,
  TQuery extends RequestSchema | unknown = unknown,
  THeaders extends RequestSchema | unknown = unknown,
  TPath extends string = string,
  TMiddlewares extends readonly TypedMiddleware<any>[] =
    readonly TypedMiddleware<any>[],
> = {
  middlewares?: TMiddlewares | TypedMiddleware<any>;
  query?: TQuery;
  headers?: THeaders;
  responses?: TResponses;
  swagger?: SwaggerRouteOptions;
  /** Cache configuration for this route. Body-based caching is not available for GET/DELETE. */
  cache?: TypedCacheRouteConfig<unknown, TQuery, TPath>;
  /** Policy configuration for this route. Accepts a single policy or an array of policies. */
  policy?: PolicyRouteConfig | PolicyRouteConfig[];
};

export type ServerHook = () => SyncOrAsync;

export type SignalEvent = Deno.Signal | NodeJS.Signals;

export type ControllerHandler<
  TPath extends string = string,
  TResponses extends Record<number, RequestSchema> = Record<
    number,
    RequestSchema
  >,
  TBody extends RequestSchema | unknown = unknown,
  TQuery extends RequestSchema | unknown = unknown,
  THeaders extends RequestSchema | unknown = unknown,
  TAll extends RequestSchema | unknown = unknown,
  TMiddlewareExt extends Record<string, any> = Record<string, never>,
> = (
  req: Request<
    ExtractParams<TPath>,
    TBody extends RequestSchema ? InferBodyType<TBody> : InferBodyType<TAll>,
    InferQueryType<TQuery> extends Record<string, any>
      ? InferQueryType<TQuery>
      : Record<string, unknown>,
    THeaders extends RequestSchema
      ? InferHeadersType<THeaders>
      : Record<string, string | string[]>
  > &
    TMiddlewareExt,
  res: Response<InferResponseMap<TResponses>>,
) => ServerHandlerReturnType<InferResponseMap<TResponses>>;
