import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { flag } from "../../decorators/command/flag.js";
import { Command } from "../base_command.js";
import { execWithPrompt, getPackageManager } from "../../package.js";
import {
  createBunBuildArgs,
  getBunBuildOutputPath,
} from "./build_command_args.js";

export default class BuildCommand extends Command {
  static commandName = "build";
  static description = "Build the project for production (Node.js or Bun)";
  static help = [
    "Build the project for production (Node.js with esbuild, or Bun with AOT compile)",
    "It will create a production build of the project in the dist directory",
    "Node.js target requires esbuild, and esbuild-plugin-copy when copying assets",
    "Bun target requires Bun 1.5+ on PATH and produces a standalone executable at dist/server",
    "Bun AOT executables do not include runtime glob imports (controllerPatterns, cron/queue massive imports) unless --aot-allow-code-from-disk is set",
    "Example: npx balda build -t ./tsconfig.json -a ./assets",
    "Example: bunx balda build --runtime bun --entry ./src/index.ts",
  ];

  @flag({
    type: "string",
    aliases: ["r"],
    name: "runtime",
    required: false,
    defaultValue: "node",
    description:
      "Build target, 'node' (esbuild bundle) or 'bun' (Bun AOT executable), default is 'node'",
  })
  static runtime: "node" | "bun";

  @flag({
    type: "boolean",
    aliases: ["c"],
    name: "clear-dist",
    required: false,
    defaultValue: false,
    description:
      "Whether to clear the dist directory before building the project",
  })
  static clearDist: boolean;

  @flag({
    type: "string",
    aliases: ["e"],
    name: "entry",
    required: false,
    defaultValue: "./src/index.ts",
    description: "The entry point of the project, default is ./src/index.ts",
  })
  static entry: string;

  @flag({
    type: "string",
    aliases: ["o"],
    name: "output",
    required: false,
    defaultValue: "./dist",
    description: "The path to the output directory, default is ./dist",
  })
  static output: string;

  @flag({
    type: "string",
    aliases: ["t"],
    name: "tsconfig",
    required: false,
    defaultValue: "./tsconfig.json",
    description:
      "The path to the tsconfig.json file, default is ./tsconfig.json",
  })
  static tsconfig: string;

  @flag({
    type: "string",
    aliases: ["a"],
    name: "assets",
    required: false,
    description:
      "The path to the assets directory that will be loaded in the production build",
  })
  static assets: string;

  @flag({
    type: "string",
    aliases: ["f"],
    name: "format",
    required: false,
    defaultValue: "esm",
    description:
      "The format to build the project, default is esm, can be 'esm' or 'cjs'",
  })
  static format: "esm" | "cjs";

  @flag({
    type: "string",
    aliases: ["p"],
    name: "packages",
    required: false,
    description:
      "Whether to bundle node_modules, 'bundle' or 'external', defaults to external for node and bundle for bun",
  })
  static packages?: "external" | "bundle";

  @flag({
    type: "boolean",
    name: "embed-assets",
    required: false,
    defaultValue: false,
    description:
      "With --runtime bun, embed the --assets path into the executable (Bun --asset) instead of copying it to output",
  })
  static embedAssets: boolean;

  @flag({
    type: "boolean",
    name: "aot-allow-code-from-disk",
    required: false,
    defaultValue: false,
    description:
      "With --runtime bun, allow the AOT executable to import files from disk at runtime (needed for runtime glob imports)",
  })
  static aotAllowCodeFromDisk: boolean;

  @flag({
    type: "boolean",
    aliases: ["s"],
    name: "sourcemap",
    required: false,
    defaultValue: true,
    description: "Whether to generate sourcemaps or not, default is true",
  })
  static sourcemap: boolean;

  static async handle(): Promise<void> {
    if (typeof process === undefined) {
      this.logger.error("Build command is only supported in node.js");
      process.exit(1);
    }

    if (!["node", "bun"].includes(this.runtime)) {
      this.logger.error("Invalid runtime, must be 'node' or 'bun'");
      process.exit(1);
    }

    if (!["esm", "cjs"].includes(this.format)) {
      this.logger.error("Invalid format, must be 'esm' or 'cjs'");
      process.exit(1);
    }

    const packages =
      this.packages ?? (this.runtime === "bun" ? "bundle" : "external");
    if (!["bundle", "external"].includes(packages)) {
      this.logger.error("Invalid packages, must be 'bundle' or 'external'");
      process.exit(1);
    }

    if (this.runtime === "bun") {
      this.handleBunBuild(packages);
      return;
    }

    const isEsBuildInstalled = await import("esbuild")
      .then((esbuild) => true)
      .catch(() => false);

    if (!isEsBuildInstalled) {
      const [packageManager, packageManagerCommand, devFlag] =
        await getPackageManager();

      const didInstall = await execWithPrompt(
        `${packageManager} ${packageManagerCommand} esbuild ${devFlag}`,
        packageManager,
        ["esbuild"],
        {
          stdio: "inherit",
        },
      );

      if (!didInstall) {
        this.logger.warn(
          `User chose to not continue with the installation of esbuild, exiting...`,
        );
        process.exit(0);
      }
    }

    const esbuild = await import("esbuild").catch((err) => {
      this.logger.error(
        "esbuild is not installed, please install it with `npm install -D esbuild` to use the build command",
      );
      throw new Error("esbuild is not installed");
    });

    const assetsDir = path.join(this.output, "assets");
    const plugins = [];
    if (this.assets) {
      const { copy } = await import("esbuild-plugin-copy").catch((err) => {
        this.logger.error(
          "esbuild-plugin-copy is not installed, please install it with `npm install -D esbuild-plugin-copy` to use the build command",
        );
        throw new Error("esbuild-plugin-copy is not installed");
      });

      if (!fs.existsSync(assetsDir)) {
        fs.mkdirSync(assetsDir, { recursive: true });
      }

      plugins.push(
        copy({
          assets: {
            from: this.assets,
            to: assetsDir,
          },
        }),
      );
    }

    if (this.clearDist && fs.existsSync(this.output)) {
      this.logger.info(`Clearing dist directory...`);
      fs.rmSync(this.output, { recursive: true });
    }

    this.logger.info(`Building project...`);
    const outFile = path.join(this.output, "server.js");
    const result = await esbuild.build({
      tsconfig: this.tsconfig,
      entryPoints: [this.entry],
      bundle: true,
      platform: "node",
      outfile: outFile,
      minify: true,
      sourcemap: this.sourcemap,
      plugins,
      format: this.format,
      packages,
    });

    if (result.errors.length) {
      this.logger.error(
        JSON.stringify(
          {
            message: "Failed to build the project",
            errors: result.errors,
          },
          null,
          2,
        ),
      );

      process.exit(1);
    }

    if (result.warnings.length) {
      this.logger.warn(
        JSON.stringify(
          {
            message: "Failed to build the project",
            warnings: result.warnings,
          },
          null,
          2,
        ),
      );
    }

    this.logger.info(
      JSON.stringify(
        {
          message: `Project built successfully in ${outFile}`,
          output: outFile,
          assets: this.assets ? true : false,
        },
        null,
        2,
      ),
    );
    process.exit(0);
  }

  private static handleBunBuild(packages: "bundle" | "external"): void {
    if (this.clearDist && fs.existsSync(this.output)) {
      this.logger.info(`Clearing dist directory...`);
      fs.rmSync(this.output, { recursive: true, force: true });
    }
    fs.mkdirSync(this.output, { recursive: true });

    const args = createBunBuildArgs({
      entry: this.entry,
      output: this.output,
      format: this.format,
      packages,
      sourcemap: this.sourcemap,
      tsconfig: fs.existsSync(this.tsconfig) ? this.tsconfig : undefined,
      assets: this.assets,
      embedAssets: this.embedAssets,
      aotAllowCodeFromDisk: this.aotAllowCodeFromDisk,
    });

    this.logger.info("Building project with Bun AOT compiler...");
    const result = spawnSync("bun", args, {
      stdio: "inherit",
      cwd: process.cwd(),
    });

    if (result.error) {
      this.logger.error(
        `Failed to run bun: ${result.error.message}. Make sure Bun 1.5+ is installed and on PATH.`,
      );
      process.exit(1);
    }

    if (result.status !== 0) {
      this.logger.error("Failed to build the project with Bun");
      process.exit(1);
    }

    if (this.assets && !this.embedAssets) {
      const assetsDir = path.join(this.output, "assets");
      fs.mkdirSync(assetsDir, { recursive: true });
      fs.cpSync(this.assets, assetsDir, { recursive: true });
    }

    const outFile = getBunBuildOutputPath(this.output);
    this.logger.info(
      JSON.stringify(
        {
          message: `Project built successfully in ${outFile}`,
          output: outFile,
          assets: this.assets ? true : false,
          embeddedAssets: Boolean(this.assets && this.embedAssets),
        },
        null,
        2,
      ),
    );
    process.exit(0);
  }
}
