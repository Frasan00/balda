import type { Router as ExpressRouter, RequestHandler } from "express";
import { cacheMiddleware } from "../cache/cache.middleware.js";
import { MemoryCacheProvider } from "../cache/providers/memory_cache_provider.js";
import { RedisCacheProvider } from "../cache/providers/redis_cache_provider.js";
import type {
  CachePluginOptions,
  CacheProvider,
} from "../cache/cache.types.js";
import { AjvStateManager } from "../ajv/ajv.js";
import {
  errorFactory,
  resolveExposeErrorDetails,
  setExposeErrorDetails,
} from "../errors/error_factory.js";
import { MethodNotAllowedError } from "../errors/method_not_allowed.js";
import { RouteNotFoundError } from "../errors/route_not_found.js";
import { GraphQL } from "../graphql/graphql.js";
import { logger } from "../logger/logger.js";
import { MockServer } from "../mock/mock_server.js";
import { asyncLocalStorage } from "../plugins/async_local_storage/async_local_storage.js";
import type { AsyncLocalStorageContextSetters } from "../plugins/async_local_storage/async_local_storage_types.js";
import { bodyParser } from "../plugins/body_parser/body_parser.js";
import type { BodyParserOptions } from "../plugins/body_parser/body_parser_types.js";
import { compression } from "../plugins/compression/compression.js";
import type { CompressionOptions } from "../plugins/compression/compression_types.js";
import { cookie } from "../plugins/cookie/cookie.js";
import type { CookieMiddlewareOptions } from "../plugins/cookie/cookie_types.js";
import { cors } from "../plugins/cors/cors.js";
import type { CorsOptions } from "../plugins/cors/cors_types.js";
import {
  createExpressAdapter,
  expressMiddleware,
  mountExpressRouter,
} from "../plugins/express/express.js";
import { helmet } from "../plugins/helmet/helmet.js";
import type { HelmetOptions } from "../plugins/helmet/helmet_types.js";
import { log } from "../plugins/log/log.js";
import type { LogOptions } from "../plugins/log/log_types.js";
import { methodOverride } from "../plugins/method_override/method_override.js";
import type { MethodOverrideOptions } from "../plugins/method_override/method_override_types.js";
import { rateLimiter } from "../plugins/rate_limiter/rate_limiter.js";
import type {
  RateLimiterKeyOptions,
  StorageOptions,
} from "../plugins/rate_limiter/rate_limiter_types.js";
import { session } from "../plugins/session/session.js";
import type { SessionOptions } from "../plugins/session/session_types.js";
import { serveStatic } from "../plugins/static/static.js";
import type { StaticPluginOptions } from "../plugins/static/static_types.js";
import { swagger } from "../plugins/swagger/swagger.js";
import { timeout as timeoutMw } from "../plugins/timeout/timeout.js";
import type { TimeoutOptions } from "../plugins/timeout/timeout_types.js";
import { trustProxy } from "../plugins/trust_proxy/trust_proxy.js";
import type { TrustProxyOptions } from "../plugins/trust_proxy/trust_proxy_types.js";
import { nativeCwd } from "../runtime/native_cwd.js";
import { NativeEnv } from "../runtime/native_env.js";
import { nativeExit } from "../runtime/native_exit.js";
import { nativeFs } from "../runtime/native_fs.js";
import { nativePath } from "../runtime/native_path.js";
import { ServerConnector } from "../runtime/native_server/server_connector.js";
import type {
  HttpMethod,
  HttpsServerOptions,
  RuntimeServerMap,
  ServerCloseOptions,
  ServerListenCallback,
  ServerRouteHandler,
  ServerRouteMiddleware,
  ServerTapOptions,
} from "../runtime/native_server/server_types.js";
import {
  createFetchHandler,
  createGraphQLHandlerInitializer,
} from "../runtime/native_server/server_utils.js";
import { runtime } from "../runtime/runtime.js";
import type { SyncOrAsync } from "../type_util.js";
import { router } from "./router/router.js";
import type { ClientRouter, Route } from "./router/router_type.js";
import type { TypedMiddleware } from "./http/typed_middleware.js";
import type {
  FetchHandler,
  HttpClient,
  InjectFunction,
  ResolvedServerOptions,
  ServerErrorHandler,
  ServerHook,
  ServerInterface,
  ServerOptions,
  ServerPlugin,
  ServerPluginConfig,
  SignalEvent,
} from "./server_types.js";
import type { MockServerOptions } from "../mock/mock_server_types.js";
import type { MockResponse } from "../mock/mock_response.js";
import { setPolicyErrorHandler } from "./policy/policy_error_handler_registry.js";
import type { PolicyErrorHandlerOptions } from "./policy/policy_error_handler_registry.js";
import { setValidationErrorHandler } from "./router/validation_error_handler_registry.js";
import type { ValidationErrorHandlerOptions } from "./router/validation_error_handler_registry.js";
import type { RequestSchema } from "../decorators/validation/validate_types.js";
import { CronService } from "../cron/cron.js";
import { MqttService } from "../mqtt/mqtt.js";
import { defineQueueConfiguration } from "../queue/queue_config.js";
import { QueueService } from "../queue/queue_service.js";

/**
 * The server class that is used to create and manage the server
 */
/** Cookie must run before session so `req.cookies` / `req.signedCookies` exist. */
const PLUGIN_APPLY_ORDER: Partial<Record<keyof ServerPluginConfig, number>> = {
  cookie: 0,
  session: 1,
};

function getPluginApplyOrder(pluginName: string): number {
  return PLUGIN_APPLY_ORDER[pluginName as keyof ServerPluginConfig] ?? 50;
}

export class Server<
  H extends HttpClient = HttpClient,
> implements ServerInterface {
  readonly _brand = "BaldaServer" as const;
  readonly #nativeEnv: NativeEnv = new NativeEnv();
  readonly serverOptions: ResolvedServerOptions;
  readonly router: ClientRouter = router;
  readonly logger;

  isListening: boolean;
  isProduction: boolean;
  exposeErrorDetails: boolean;
  graphql: GraphQL;

  #bootstrapPromise?: Promise<void>;
  #serverConnector: ServerConnector;
  #globalMiddlewares: ServerRouteMiddleware[] = [];
  #controllerImportBlacklistedPaths: string[] = ["node_modules"];
  #notFoundHandler?: ServerRouteHandler;
  #httpsOptions?: HttpsServerOptions;
  #beforeStartHooks: ServerHook[] = [];
  #beforeCloseHooks: ServerHook[] = [];
  #mockServerInstance?: MockServer;
  #closePromise?: Promise<void>;

  readonly inject: InjectFunction;
  readonly fetch: FetchHandler;

  /**
   * The constructor for the server
   * @warning Routes will only be defined after calling the `listen` method so you're free to define middlewares before calling it
   * @param options - The options for the server
   * @param options.port - The port to listen on, if not provided, it will use the PORT environment variable, if not provided, it will default to 80
   * @param options.host - The hostname to listen on, if not provided, it will use the HOST environment variable, if not provided, it will default to 0.0.0.0
   * @param options.controllerPatterns - The patterns to match for controllers, defaults to an empty array
   * @param options.plugins - The plugins to apply to the server, by default no plugins are applied, plugins are applied in the order they are defined in the options
   * @param options.logger - The pino logger to use for the server, by default a default logger is used
   * @param options.tapOptions - Options fetch to the runtime server before the server is up and running
   * @param options.abortSignal - An optional AbortSignal to gracefully shutdown the server when aborted
   * @param options.ajvInstance - An optional AJV instance to use for validation, if not provided, a default instance will be used
   * @param options.httpClient - The HTTP server mode, it can be "http", "https", "http2" or "http2-secure", by default it's "http", if you set it to "https" or "http2-secure" you must also provide the httpsOptions (Node.js and Bun)
   * @param options.nodeHttpClient - Deprecated alias for `httpClient`
   * @param options.httpsOptions - The TLS options to use if httpClient is set to "https" or "http2-secure" (Node.js and Bun)
   */
  constructor(options?: ServerOptions<H>) {
    this.logger = (options?.logger ?? logger).child({ scope: "Balda" });
    const httpClient = (options?.httpClient ??
      options?.nodeHttpClient ??
      "http") as H;
    this.serverOptions = {
      httpClient,
      nodeHttpClient: httpClient,
      port:
        (options?.port ?? Number(this.#nativeEnv.get("PORT") || "80")) || 80,
      host: options?.host ?? this.#nativeEnv.get("HOST") ?? "0.0.0.0",
      controllerPatterns: options?.controllerPatterns ?? [],
      plugins: options?.plugins ?? {},
      tapOptions: options?.tapOptions ?? ({} as ServerTapOptions),
      swagger: options?.swagger ?? true,
      graphql: options?.graphql ?? undefined,
      abortSignal: options?.abortSignal,
      background: options?.background,
    };

    if (options?.ajvInstance) {
      AjvStateManager.setGlobalInstance(options.ajvInstance);
    }

    this.#httpsOptions =
      httpClient === "https" || httpClient === "http2-secure"
        ? (options as ServerOptions<"https">).httpsOptions
        : undefined;

    this.isListening = false;
    this.isProduction = this.#nativeEnv.get("NODE_ENV") === "production";
    this.exposeErrorDetails = resolveExposeErrorDetails(
      options?.exposeErrorDetails,
      this.#nativeEnv.get("NODE_ENV"),
    );
    setExposeErrorDetails(this.exposeErrorDetails);
    this.graphql = new GraphQL(this.serverOptions.graphql);

    this.#serverConnector = new ServerConnector({
      routes: [],
      port: this.serverOptions.port,
      host: this.serverOptions.host,
      tapOptions: this.serverOptions.tapOptions,
      runtime: runtime.type,
      httpClient: this.serverOptions.httpClient,
      httpsOptions: this.#httpsOptions,
      graphql: this.graphql,
    });

    this.setupAbortSignalHandler();
    this.inject = this.createInjectFunction();
    this.fetch = this.createFetchFunction();
  }

  get protectedKeys(): string[] {
    const own = Object.getOwnPropertyNames(this);
    const proto = Object.getPrototypeOf(this);
    const protoNames = proto ? Object.getOwnPropertyNames(proto) : [];
    return Array.from(new Set([...own, ...protoNames]));
  }

  get url(): string {
    return this.#serverConnector.url;
  }

  get port(): number {
    return this.#serverConnector.port;
  }

  /**
   * @throws if set while server is already listening
   */
  set port(value: number) {
    if (this.isListening) {
      throw new Error(
        "Cannot change port while server is listening, please call `.close()` before changing the port",
      );
    }

    this.#serverConnector.port = value;
  }

  get host(): string {
    return this.#serverConnector.host;
  }

  get routes(): Route[] {
    return router.getRoutes() || [];
  }

  get fs(): typeof nativeFs {
    return nativeFs;
  }

  getEnvironment(): Record<string, string> {
    return this.#nativeEnv.getEnvironment();
  }

  tmpDir(...append: string[]): string {
    const baseTmpDir = "tmp";
    return nativePath.join(baseTmpDir, ...append);
  }

  getNodeServer(): RuntimeServerMap<"node", H> {
    if (runtime.type !== "node") {
      throw new Error(
        "Server is not using node runtime, you can't call `.getNodeServer()`",
      );
    }

    return this.#serverConnector.getServer("node") as RuntimeServerMap<
      "node",
      H
    >;
  }

  getBunServer(): RuntimeServerMap<"bun"> {
    if (runtime.type !== "bun") {
      throw new Error(
        "Server is not using bun runtime, you can't call `.getBunServer()`",
      );
    }

    return this.#serverConnector.getServer("bun");
  }

  getDenoServer(): RuntimeServerMap<"deno"> {
    if (runtime.type !== "deno") {
      throw new Error(
        "Server is not using deno runtime, you can't call `.getDenoServer()`",
      );
    }

    return this.#serverConnector.getServer("deno");
  }

  embed(key: string, value: any): void {
    if (typeof key !== "string" || key.trim() === "") {
      throw new Error(
        `Invalid key provided to embed: ${key}. Key must be a non-empty string.`,
      );
    }

    if (this.protectedKeys.includes(key) || key === "constructor") {
      throw new Error(
        `Cannot embed value with key '${key}' as it conflicts with a protected server property`,
      );
    }

    Object.defineProperty(this, key, {
      value,
      writable: false,
      configurable: true,
      enumerable: true,
    });
  }

  exit(code: number = 0): void {
    nativeExit.exit(code);
  }

  on(event: SignalEvent, cb: () => SyncOrAsync): void;
  on(event: string, cb: () => SyncOrAsync): void;
  on(event: SignalEvent | string, cb: () => SyncOrAsync): void {
    switch (runtime.type) {
      case "bun":
      case "node":
        process.on(event, cb);
        break;
      case "deno":
        Deno.addSignalListener(event as Deno.Signal, cb);
        break;
      default:
        throw new Error(
          `Unsupported runtime: ${runtime.type}, only node, bun and deno are supported`,
        );
    }
  }

  once(event: SignalEvent, cb: () => SyncOrAsync): void;
  once(event: string, cb: () => SyncOrAsync): void;
  once(event: SignalEvent | string, cb: () => SyncOrAsync): void {
    switch (runtime.type) {
      case "bun":
      case "node":
        process.once(event, cb);
        break;
      case "deno":
        Deno.addSignalListener(event as Deno.Signal, cb);
        break;
      default:
        throw new Error(
          `Unsupported runtime: ${runtime.type}, only node, bun and deno are supported`,
        );
    }
  }

  use(...middlewares: (ServerRouteMiddleware | TypedMiddleware<any>)[]): void {
    this.#globalMiddlewares.push(...middlewares);
  }

  useExpress(
    pathOrMiddleware: string | RequestHandler | ExpressRouter,
    maybeMiddleware?: RequestHandler | ExpressRouter,
  ): void {
    const adapter = createExpressAdapter(this);
    adapter.use(pathOrMiddleware, maybeMiddleware);
  }

  expressMiddleware(middleware: RequestHandler): ServerRouteMiddleware {
    return expressMiddleware(middleware);
  }

  mountExpressRouter(basePath: string, expressRouter: ExpressRouter): void {
    mountExpressRouter(basePath, expressRouter);
  }

  setErrorHandler(errorHandler?: ServerErrorHandler): void {
    this.#globalMiddlewares.unshift(async (req, res, next) => {
      try {
        await next();
      } catch (error) {
        await errorHandler?.(req, res, next, error as Error);
      }
    });
  }

  setNotFoundHandler(notFoundHandler?: ServerRouteHandler): void {
    this.#notFoundHandler = notFoundHandler?.bind(this);
  }

  setValidationErrorHandler<T extends RequestSchema>(
    options: ValidationErrorHandlerOptions<T>,
  ): void {
    setValidationErrorHandler(options);
  }

  setPolicyErrorHandler<T extends RequestSchema>(
    options: PolicyErrorHandlerOptions<T>,
  ): void {
    setPolicyErrorHandler(options);
  }

  beforeStart(hook: ServerHook): void {
    this.#beforeStartHooks.push(hook);
  }

  beforeClose(hook: ServerHook): void {
    this.#beforeCloseHooks.push(hook);
  }

  listen(cb?: ServerListenCallback): void;
  listen(port: number, cb?: ServerListenCallback): void;
  listen(
    portOrCb?: number | ServerListenCallback,
    maybeCb?: ServerListenCallback,
  ): void {
    const cb = typeof portOrCb === "function" ? portOrCb : maybeCb;

    if (typeof portOrCb === "number" && Number.isFinite(portOrCb)) {
      this.port = portOrCb;
    }

    if (this.isListening) {
      throw new Error(
        "Server is already listening, you can't call `.listen()` multiple times",
      );
    }

    const basePayload: Parameters<ServerListenCallback>[0] = {
      port: this.port,
      host: this.host,
      url: this.url,
    };

    this.bootstrap()
      .then(async () => {
        for (const hook of this.#beforeStartHooks) {
          await hook();
        }

        this.#serverConnector.listen();
        this.isListening = true;

        cb?.({ ...basePayload, error: undefined });
      })
      .catch((error) => {
        cb?.({ ...basePayload, error });
      });
  }

  async waitUntilListening(port?: number): Promise<{
    port: number;
    host: string;
    url: string;
  }> {
    port ??= this.port;
    return new Promise((resolve, reject) => {
      try {
        this.listen(port, () => {
          resolve({
            port: this.port,
            host: this.host,
            url: this.url,
          });
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  /**
   * Closes the server and frees the port
   * This method is idempotent and can be called multiple times safely
   * @param options.timeoutMs - Maximum time to wait for open connections to drain before
   * they're forced closed. See {@link ServerCloseOptions}.
   * @returns A promise that resolves when the server is closed
   */
  async close(options?: ServerCloseOptions): Promise<void> {
    await this.disconnect(options);
  }

  /**
   * Disconnects the server and frees the port
   * This method is idempotent and can be called multiple times safely - a call made while
   * one is already in flight awaits that same shutdown instead of starting a second one
   * @param options.timeoutMs - Maximum time to wait for open connections to drain before
   * they're forced closed. See {@link ServerCloseOptions}.
   * @returns A promise that resolves when the server is disconnected
   */
  async disconnect(options?: ServerCloseOptions): Promise<void> {
    if (this.#closePromise) {
      return this.#closePromise;
    }

    if (!this.isListening) {
      this.logger.warn(
        "Trying to disconnect the server that is not listening, ignoring",
      );
      return;
    }

    this.#closePromise = (async () => {
      let hookError: unknown;
      for (const hook of this.#beforeCloseHooks) {
        try {
          await hook();
        } catch (error) {
          hookError ??= error;
          this.logger.error({ error }, "beforeClose hook failed");
        }
      }

      try {
        // Always closes the transport, even if a hook above threw - a broken hook must
        // not leave the port bound.
        await this.#serverConnector.close(options);
      } finally {
        this.isListening = false;
      }

      if (hookError) {
        throw hookError;
      }
    })().finally(() => {
      this.#closePromise = undefined;
    });

    return this.#closePromise;
  }

  getMockServer(
    options?: Pick<ServerOptions, "controllerPatterns">,
  ): MockServer {
    return new MockServer(this, options);
  }

  async ensureBootstrapped(
    options?: Pick<ServerOptions, "controllerPatterns">,
  ): Promise<void> {
    await this.bootstrap(options);
  }

  private createInjectFunction(): InjectFunction {
    const getMock = (): MockServer => {
      if (!this.#mockServerInstance) {
        this.#mockServerInstance = new MockServer(this);
      }
      return this.#mockServerInstance;
    };

    const injectFn = <
      TResponse = any,
      TBody = any,
      TQuery extends Record<string, string> = any,
    >(
      method: HttpMethod,
      path: string,
      options?: MockServerOptions<TBody, TQuery>,
    ): Promise<MockResponse<TResponse>> => {
      return getMock().request<TResponse, TBody, TQuery>(method, path, options);
    };

    injectFn.get = <
      TResponse = any,
      TQuery extends Record<string, string> = any,
    >(
      path: string,
      options?: Omit<
        MockServerOptions<never, TQuery>,
        "body" | "formData" | "urlencoded"
      >,
    ): Promise<MockResponse<TResponse>> => {
      return getMock().get<TResponse, TQuery>(path, options);
    };

    injectFn.post = <
      TResponse = any,
      TBody = any,
      TQuery extends Record<string, string> = any,
    >(
      path: string,
      options?: MockServerOptions<TBody, TQuery>,
    ): Promise<MockResponse<TResponse>> => {
      return getMock().post<TResponse, TBody, TQuery>(path, options);
    };

    injectFn.put = <
      TResponse = any,
      TBody = any,
      TQuery extends Record<string, string> = any,
    >(
      path: string,
      options?: MockServerOptions<TBody, TQuery>,
    ): Promise<MockResponse<TResponse>> => {
      return getMock().put<TResponse, TBody, TQuery>(path, options);
    };

    injectFn.patch = <
      TResponse = any,
      TBody = any,
      TQuery extends Record<string, string> = any,
    >(
      path: string,
      options?: MockServerOptions<TBody, TQuery>,
    ): Promise<MockResponse<TResponse>> => {
      return getMock().patch<TResponse, TBody, TQuery>(path, options);
    };

    injectFn.delete = <
      TResponse = any,
      TQuery extends Record<string, string> = any,
    >(
      path: string,
      options?: Omit<MockServerOptions<never, TQuery>, "body" | "formData">,
    ): Promise<MockResponse<TResponse>> => {
      return getMock().delete<TResponse, TQuery>(path, options);
    };

    return injectFn;
  }

  /**
   * Builds `this.fetch` - a portable `fetch(request) => Promise<response>` handler built on the
   * same `createFetchHandler` pipeline Bun and Deno use for `listen()`. No `attachConnInfo`/`tap`/
   * `tryUpgradeWebSocket` deps are wired here since there is no underlying platform server object
   * to hook into outside of `listen()`, so the returned response is always defined.
   */
  private createFetchFunction(): FetchHandler {
    const ensureGraphQLHandler = createGraphQLHandlerInitializer(this.graphql);
    const handler = createFetchHandler({
      graphql: this.graphql,
      ensureGraphQLHandler,
    });

    return async (request: Request): Promise<Response> => {
      await this.ensureBootstrapped();
      // Always defined: this handler is built with no tap/WS deps, so createFetchHandler's
      // "handled with no response" branches (Bun's WS-upgrade protocol) are never reachable.
      return (await handler(request)) as Response;
    };
  }

  private async importControllers(
    customControllerPatterns?: string[],
  ): Promise<void> {
    const controllerPatterns =
      customControllerPatterns ?? this.serverOptions.controllerPatterns;

    // Skip controller import if no patterns provided
    if (!controllerPatterns || controllerPatterns.length === 0) {
      return;
    }

    try {
      let controllerPaths = await Promise.all(
        controllerPatterns.map(async (pattern) => {
          return nativeFs.glob(pattern, {
            cwd: nativeCwd.getCwd(),
          });
        }),
      ).then((paths) => paths.flat());

      controllerPaths = controllerPaths.flat();
      controllerPaths = controllerPaths.filter(
        (path) =>
          !this.#controllerImportBlacklistedPaths.some((blacklistedPath) =>
            path.includes(blacklistedPath),
          ),
      );

      this.logger.debug(
        `Found ${controllerPaths.length} controllers to import`,
      );
      await Promise.all(
        controllerPaths.map(async (controllerPath) => {
          this.logger.debug(`Importing controller ${controllerPath}`);
          await import(controllerPath).catch((err) => {
            this.logger.error(
              `Error importing controller ${controllerPath}: ${err}`,
            );
          });
        }),
      );
    } catch (error) {
      this.logger.warn(
        `Could not auto-import controllers: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private applyPlugins(plugins: ServerPlugin): void {
    if (Array.isArray(plugins)) {
      this.use(...plugins);
      return;
    }
    const pluginEntries = Object.entries(plugins).sort(
      ([pluginA], [pluginB]) =>
        getPluginApplyOrder(pluginA) - getPluginApplyOrder(pluginB),
    );

    pluginEntries.forEach(([pluginName, pluginOptions]) => {
      switch (pluginName as keyof ServerPluginConfig) {
        case "bodyParser":
          this.use(bodyParser(pluginOptions as BodyParserOptions));
          break;
        case "cors":
          this.use(cors(pluginOptions as CorsOptions));
          break;
        case "static":
          this.use(serveStatic(pluginOptions as StaticPluginOptions));
          break;
        case "helmet":
          this.use(helmet(pluginOptions as HelmetOptions));
          break;
        case "cookie":
          this.use(cookie(pluginOptions as CookieMiddlewareOptions));
          break;
        case "methodOverride":
          this.use(methodOverride(pluginOptions as MethodOverrideOptions));
          break;
        case "compression":
          this.use(compression(pluginOptions as CompressionOptions));
          break;
        case "log":
          this.use(log(pluginOptions as LogOptions));
          break;
        case "rateLimiter":
          const { keyOptions, storageOptions } = pluginOptions as {
            keyOptions?: RateLimiterKeyOptions;
            storageOptions?: StorageOptions;
          };

          this.use(rateLimiter(keyOptions, storageOptions));
          break;
        case "trustProxy":
          this.use(trustProxy(pluginOptions as TrustProxyOptions));
          break;
        case "timeout":
          this.use(timeoutMw(pluginOptions as TimeoutOptions));
          break;
        case "session":
          this.use(session(pluginOptions as SessionOptions));
          break;
        case "asyncLocalStorage":
          this.use(
            asyncLocalStorage(pluginOptions as AsyncLocalStorageContextSetters),
          );
          break;
        case "cache": {
          const opts = pluginOptions as CachePluginOptions;
          let provider: CacheProvider;
          if (
            opts.provider &&
            typeof opts.provider === "object" &&
            "get" in opts.provider
          ) {
            provider = opts.provider;
          } else if (opts.provider === "redis") {
            provider = new RedisCacheProvider(opts.redis);
          } else {
            provider = new MemoryCacheProvider();
          }
          this.use(cacheMiddleware(provider, opts));
          break;
        }
        default:
          this.logger.warn(`Unknown plugin ${pluginName}`);
          break;
      }
    });
  }

  /**
   * Initializes the server by importing the controllers and applying the plugins, it's idempotent, it will not re-import the controllers or apply the plugins if the server was already initialized (e.g. mockServer init)
   * @internal
   */
  private bootstrap(
    options?: Pick<ServerOptions, "controllerPatterns">,
  ): Promise<void> {
    if (this.#bootstrapPromise) {
      return this.#bootstrapPromise;
    }

    this.#bootstrapPromise = (async () => {
      await this.importControllers(options?.controllerPatterns);
      this.applyPlugins(this.serverOptions.plugins);

      if (this.serverOptions.swagger) {
        swagger(this.serverOptions.swagger);
      }

      this.registerNotFoundRoutes();
      if (this.#globalMiddlewares.length) {
        router.applyGlobalMiddlewaresToAllRoutes(this.#globalMiddlewares);
      }

      await this.startBackgroundServices();
    })();

    return this.#bootstrapPromise;
  }

  /**
   * Bootstraps the configured background services (crons, mqtt, queues) from
   * the `ServerOptions.background` option. This is an explicit alternative to
   * the glob-based `massiveImport*` helpers.
   * @internal
   */
  private async startBackgroundServices(): Promise<void> {
    const background = this.serverOptions.background;
    if (!background) {
      return;
    }

    const { crons, mqtt: mqttOpts, queues } = background;

    if (queues?.config) {
      defineQueueConfiguration(queues.config);
    }

    if (crons?.length) {
      const { cron } = await import("../cron/cron_factory.js");
      for (const job of crons) {
        const handle = cron(job.schedule, job.options);
        await handle.start(job.handler as Parameters<typeof handle.start>[0]);
      }
    }

    if (mqttOpts) {
      if (mqttOpts.subscribe?.length) {
        for (const sub of mqttOpts.subscribe) {
          await MqttService.register(
            `programmatic:${sub.topic}:${MqttService.subscriptionCounter++}`,
            sub.topic as never,
            sub.handler as never,
            sub.options,
          );
        }
      }
      await MqttService.connect(mqttOpts.connect);
    }

    if (queues?.run) {
      await QueueService.run();
    }
  }

  /**
   * Handles not found routes by delegating to custom handler or default error response
   * Checks if the path exists for other methods and returns 405 if so
   * @internal
   */
  private handleNotFound: ServerRouteHandler = (req, res) => {
    const pathname = new URL(req.url).pathname;
    const allMethods = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
    const allowedMethods: string[] = [];

    for (const method of allMethods) {
      if (method === req.method.toUpperCase()) {
        continue;
      }

      const match = router.find(method, pathname);
      if (match && match.handler !== this.handleNotFound) {
        allowedMethods.push(method);
      }
    }

    const error = allowedMethods.length
      ? new MethodNotAllowedError(pathname, req.method)
      : new RouteNotFoundError(pathname, req.method);

    // The raw error (with stack/cause) is passed as context so a custom handler
    // can log or expose details even when exposeErrorDetails is off.
    if (this.#notFoundHandler) {
      this.#notFoundHandler(req, res, error);
      return;
    }

    if (allowedMethods.length) {
      res.setHeader("Allow", allowedMethods.join(", "));
      res.methodNotAllowed({
        ...errorFactory(error),
      });

      return;
    }

    res.notFound({
      ...errorFactory(error),
    });
  };

  /**
   * Registers a not found route for all routes that are not defined
   * @internal
   */
  private registerNotFoundRoutes(): void {
    // The not-found fallback lives in the catch-all "any" tree so it applies to
    // every HTTP method (including future/unknown ones like QUERY). A specific
    // method route or a user `router.any()` route always takes precedence.
    // If the user already registered a root catch-all `any("*")`/`any("/*")`,
    // skip so we don't clobber their handler at bootstrap.
    const hasCatchAll = router
      .getRoutes()
      .some(
        (r) => r.method === "*" && r.path.replace(/^\/+|\/+$/g, "") === "*",
      );
    if (hasCatchAll) {
      return;
    }

    router.addOrUpdate(
      "*",
      "*",
      [],
      this.handleNotFound,
      {},
      {
        excludeFromSwagger: true,
      },
    );
  }

  /**
   * Sets up the abort signal handler to gracefully shutdown the server when aborted
   * @internal
   */
  private setupAbortSignalHandler(): void {
    if (!this.serverOptions.abortSignal) {
      return;
    }

    const signal = this.serverOptions.abortSignal;

    if (signal.aborted) {
      this.logger.warn(
        "AbortSignal was already aborted, server will not start",
      );
      return;
    }

    signal.addEventListener("abort", async () => {
      this.logger.info("AbortSignal received, shutting down server gracefully");
      try {
        await this.disconnect();
        this.logger.info("Server shutdown completed");
      } catch (error) {
        this.logger.error(
          { error },
          "Error during server shutdown from abort signal",
        );
      }
    });
  }
}
