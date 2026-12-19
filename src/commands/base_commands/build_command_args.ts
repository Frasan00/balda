import path from "node:path";

export type BunBuildArgsOptions = {
  entry: string;
  output: string;
  format: "esm" | "cjs";
  packages: "bundle" | "external";
  sourcemap: boolean;
  tsconfig?: string;
  assets?: string;
  embedAssets?: boolean;
  aotAllowCodeFromDisk?: boolean;
  platform?: NodeJS.Platform;
};

export function getBunBuildOutputPath(
  output: string,
  platform: NodeJS.Platform = process.platform,
): string {
  return path.join(output, platform === "win32" ? "server.exe" : "server");
}

export function createBunBuildArgs(options: BunBuildArgsOptions): string[] {
  const outFile = getBunBuildOutputPath(options.output, options.platform);
  const args = [
    "build",
    options.entry,
    "--compile",
    "--aot",
    "--target=bun",
    `--outfile=${outFile}`,
    `--format=${options.format}`,
    `--packages=${options.packages}`,
    `--sourcemap=${options.sourcemap ? "external" : "none"}`,
    "--minify",
    "--keep-names",
  ];

  if (options.tsconfig) {
    args.push(`--tsconfig-override=${options.tsconfig}`);
  }
  if (options.embedAssets && options.assets) {
    args.push(`--asset=${options.assets}`);
  }
  if (options.aotAllowCodeFromDisk) {
    args.push("--aot-allow-code-from-disk");
  }

  return args;
}
