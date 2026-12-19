---
title: build
description: Build Balda project for production with esbuild or Bun's AOT compiler. Supports ESM/CJS formats, sourcemaps, standalone Bun executables, and asset copying or embedding.
keywords: [balda, build, production, esbuild, bun, aot, compile, bundle]
sidebar_position: 13
---

# build

Build the project for production using esbuild (Node.js) or Bun's AOT compiler (standalone executable).

```bash
npx balda build -t ./tsconfig.json -a ./assets
bunx balda build --runtime bun -e ./src/index.ts
```

## Flags

- `-r, --runtime <string>`: Build target: `node` (esbuild bundle) or `bun` (Bun AOT executable) (default `node`)
- `-c, --clear-dist <boolean>`: Clear dist directory before building (default `false`)
- `-e, --entry <string>`: Entry point (default `./src/index.ts`)
- `-o, --output <string>`: Output directory (default `./dist`)
- `-t, --tsconfig <string>`: Path to tsconfig.json (default `./tsconfig.json`)
- `-a, --assets <string>`: Assets directory to copy to output (or embed with `--embed-assets --runtime bun`)
- `-f, --format <string>`: Build format: `esm` or `cjs` (default `esm`)
- `-p, --packages <string>`: Package bundling: `bundle` or `external` (defaults to `external` for `node`, `bundle` for `bun`)
- `-s, --sourcemap <boolean>`: Generate sourcemaps (default `true`)
- `--embed-assets <boolean>`: With `--runtime bun`, embed the `--assets` path into the executable using Bun's `--asset` instead of copying it next to the output (default `false`)
- `--aot-allow-code-from-disk <boolean>`: With `--runtime bun`, allow the AOT executable to import files from disk at runtime (default `false`)

## Node.js (esbuild)

Requirements:

- `esbuild` installed: `npm install -D esbuild`
- For assets: `npm install -D esbuild-plugin-copy`

```bash
npx balda build \
  --entry ./src/server.ts \
  --output ./dist \
  --assets ./public \
  --format esm \
  --clear-dist
```

Output:

- Main file: `./dist/server.js`
- Assets (if specified): `./dist/assets/*`
- Source maps (if enabled): `./dist/server.js.map`

## Bun (AOT standalone executable)

Requires Bun 1.5+ available on `PATH`. This runs `bun build --compile --aot` to compile the server into a native executable.

```bash
bunx balda build \
  --runtime bun \
  --entry ./src/server.ts \
  --output ./dist \
  --clear-dist
```

Output:

- Standalone executable: `./dist/server` (`./dist/server.exe` on Windows)
- Assets (if specified without `--embed-assets`): `./dist/assets/*`
- Assets embedded with `--embed-assets`: available through `Bun.embeddedFiles` in the executable
- Source maps (if enabled): `./dist/server.map`

Bun AOT caveats:

- Type errors fail the build.
- The executable is built for the current platform only and does not autoload `.env` or `bunfig.toml` by default.
- Runtime glob imports such as `controllerPatterns`, `CronService.massiveImportCronJobs`, and `QueueService.massiveImportQueues` are not included unless the files are statically imported or `--aot-allow-code-from-disk` is passed (which requires those files to stay on disk).
- Embedded assets are read from `Bun.embeddedFiles`, not from the filesystem with `node:fs`.
