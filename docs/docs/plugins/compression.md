---
title: Compression Plugin
description: Automatically compress response bodies with Brotli or gzip. Reduce bandwidth and improve load times for production APIs.
keywords: [balda, compression, gzip, brotli, bandwidth, performance]
sidebar_position: 4
---

# Compression

Automatically compress response bodies using Brotli (preferred) or gzip to reduce bandwidth and improve load times.

## Quick Start

```typescript
import { Server } from "balda";

const app = new Balda({
  plugins: {
    compression: {
      threshold: 1024,
      level: 6,
    },
  },
});
```

## Configuration

### Basic Options

```typescript
compression({
  threshold: 1024, // Only compress responses larger than 1KB
  level: 6, // gzip level (0-9)
  brotli: true, // Prefer Brotli when the client accepts it
  brotliQuality: 4, // Brotli quality (0-11)
});
```

### Custom Content Type Filtering

```typescript
compression({
  threshold: 2048,
  level: 9,
  filter: [/text\/.+/, /application\/json/, /application\/javascript/],
});
```

## Options

| Option          | Type       | Default           | Description                                                |
| --------------- | ---------- | ----------------- | ---------------------------------------------------------- |
| `threshold`     | `number`   | `1024`            | Minimum response size in bytes to trigger compression      |
| `level`         | `number`   | `6`               | gzip level (0 = no compression, 9 = maximum)               |
| `brotli`        | `boolean`  | `true`            | Enable Brotli when the client accepts it                   |
| `brotliQuality` | `number`   | `4`               | Brotli quality (0 = fastest, 11 = smallest output)         |
| `filter`        | `RegExp[]` | Common text types | Content types to compress (regex patterns)                 |

## Default Compressible Types

By default, compression applies to:

- All text types (`text/*`)
- JSON (`application/json`, `application/*+json`)
- JavaScript (`application/javascript`)
- XML (`application/xml`, `application/*+xml`)

## How It Works

1. Negotiates `br` or `gzip` from the client's `Accept-Encoding` header, honoring q-values and preferring Brotli on ties
2. Verifies response size exceeds threshold
3. Matches content type against filter patterns
4. Compresses response body using Brotli or gzip
5. Sets `Content-Encoding: br` (or `gzip`) and updates `Content-Length`

## Performance Tips

- **Lower threshold** for faster networks (512 bytes)
- **Higher threshold** for slower networks (2048+ bytes)
- **gzip level 6** balances speed and compression ratio; levels 1-3 for CPU-constrained environments and 9 for maximum savings
- **Brotli quality 4** is a good dynamic-response default; higher values trade CPU for smaller payloads
- On Bun 1.5+, gzip and Brotli both use Bun's native accelerated implementations

## Example: Production Config

```typescript
const app = new Balda({
  plugins: {
    compression: compression({
      threshold: 1024,
      level: 6,
      brotliQuality: 4,
      filter: [
        /text\/.+/,
        /application\/json/,
        /application\/javascript/,
        /image\/svg\+xml/,
      ],
    }),
  },
});
```
