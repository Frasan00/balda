import type { ServerRouteMiddleware } from "../../runtime/native_server/server_types.js";
import type { FilePluginOptions } from "./file/file_types.js";
import type { JsonOptions } from "./json/json_options.js";
import type { UrlEncodedOptions } from "./urlencoded/urlencoded_types.js";

/**
 * Content types offered as editor completions for the `custom` parser map keys.
 * Built-in types are listed because a registration can override them.
 * Any other lowercase content type is still accepted.
 */
export type CommonCustomContentType =
  | "application/json"
  | "application/x-www-form-urlencoded"
  | "multipart/form-data"
  | "text/plain"
  | "application/xml"
  | "text/csv"
  | "application/yaml"
  | "application/x-yaml"
  | "text/yaml"
  | "application/protobuf"
  | "application/x-protobuf"
  | "application/octet-stream"
  | "application/msgpack";

/**
 * Open map: the optional literal keys drive editor completions, the index
 * signature keeps any lowercase content type assignable.
 */
export type CustomBodyParsers = {
  [K in CommonCustomContentType]?: ServerRouteMiddleware;
} & { [contentType: string]: ServerRouteMiddleware };

export type BodyParserOptions = {
  json?: JsonOptions;
  urlencoded?: UrlEncodedOptions;
  fileParser?: FilePluginOptions;
  /**
   * Content-type (lowercase, without parameters) to middleware mapping. Checked before the built-in parsers.
   * Keys autocomplete to common content types (including built-ins, which a registration overrides); any lowercase content type is accepted.
   */
  custom?: CustomBodyParsers;
};
