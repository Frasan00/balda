import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createBunBuildArgs,
  getBunBuildOutputPath,
} from "../../src/commands/base_commands/build_command_args.js";

describe("Bun build command args", () => {
  it("creates AOT compile args with node-compatible build defaults", () => {
    const args = createBunBuildArgs({
      entry: "./src/index.ts",
      output: "./dist",
      format: "esm",
      packages: "bundle",
      sourcemap: true,
    });

    expect(args).toEqual([
      "build",
      "./src/index.ts",
      "--compile",
      "--aot",
      "--target=bun",
      `--outfile=${path.join("./dist", "server")}`,
      "--format=esm",
      "--packages=bundle",
      "--sourcemap=external",
      "--minify",
      "--keep-names",
    ]);
  });

  it("maps optional flags and platform output name", () => {
    expect(getBunBuildOutputPath("./dist", "win32")).toBe(
      path.join("./dist", "server.exe"),
    );

    const args = createBunBuildArgs({
      entry: "src/server.ts",
      output: "out",
      format: "cjs",
      packages: "external",
      sourcemap: false,
      tsconfig: "./custom.json",
      assets: "public",
      embedAssets: true,
      aotAllowCodeFromDisk: true,
      platform: "win32",
    });

    expect(args).toContain("--format=cjs");
    expect(args).toContain("--packages=external");
    expect(args).toContain("--sourcemap=none");
    expect(args).toContain(`--outfile=${path.join("out", "server.exe")}`);
    expect(args).toContain("--tsconfig-override=./custom.json");
    expect(args).toContain("--asset=public");
    expect(args).toContain("--aot-allow-code-from-disk");
  });

  it("omits embedded assets when no assets path is given", () => {
    const args = createBunBuildArgs({
      entry: "./src/index.ts",
      output: "./dist",
      format: "esm",
      packages: "bundle",
      sourcemap: true,
      embedAssets: true,
    });

    expect(args.some((arg) => arg.startsWith("--asset="))).toBe(false);
  });
});
