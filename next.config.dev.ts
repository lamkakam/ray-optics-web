/**
 * Defines the shared Next.js settings used by both development and production without enabling static export.
 *
 * @remarks
 * ## Responsibilities
 *
 * - Reads `NEXT_PUBLIC_BASE_PATH` and applies it as `basePath`, defaulting to an empty string for local development.
 * - Preserves trailing slashes instead of allowing Next.js to redirect root-slash requests, keeping cold App Router navigation on the requested URL.
 * - Sets cross-origin isolation response headers for every route served by `next dev`:
 * - `Cross-Origin-Opener-Policy: same-origin`
 * - `Cross-Origin-Embedder-Policy: require-corp`
 * - Inlines the content-hashed Pyodide bundle manifest name as `NEXT_PUBLIC_PYODIDE_BUNDLE`, tying every build of the worker to the exact packages in `public/pyodide-bundle`.
 * - Preserves the worker public path under the configured base path so Web Workers created with `new Worker(new URL(..., import.meta.url))` load from the correct `_next` asset path.
 * - Disables webpack chunk splitting so the Pyodide worker remains self-contained. Webpack's default web-worker chunk loader uses `importScripts`, which is unavailable in module workers.
 * - Enables webpack's module-output experiment for every compilation so App Router browser modules shared through Next.js's development cache preserve `{ type: "module" }` instead of rewriting it to a classic worker.
 * - Explicitly enables module output only for client builds and disables it for server builds, keeping Next's development server and page-data collection CommonJS-compatible.
 * - Assigns the client webpack library to `globalThis._N_E`. This preserves Next.js's client export namespace while avoiding the unqualified `_N_E` assignment that is invalid in strict ES-module workers.
 * - Ignores `node:` and `ws` imports only in browser bundles. Pyodide 314's universal npm loader contains these imports behind a Node-runtime guard, but webpack otherwise resolves them (and emits an async `ws` chunk) while building the module worker. Server compilations retain native Node module resolution for build-time document rendering.
 * - Suppresses only the expression-dependency warning emitted from `node_modules/pyodide/pyodide.mjs`. Pyodide 314's published bundle omitted the upstream `webpackIgnore` comment and regressed a warning fixed in v0.21.3; the module-and-message filter preserves other webpack warnings and any filters supplied by Next.js.
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";

/**
 * Returns the manifest name written by `scripts/build-pyodide-bundle.js`, or
 * `undefined` before the bundle is built. The build keeps exactly one manifest.
 */
export function findPyodideBundleManifest(
  bundleDirectory: string,
): string | undefined {
  if (!existsSync(bundleDirectory)) return undefined;
  return readdirSync(bundleDirectory).find((file) =>
    /^bundle-[0-9a-f]{16}\.json$/.test(file),
  );
}

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const pyodideBundleManifest = findPyodideBundleManifest(
  join(process.cwd(), "public/pyodide-bundle"),
);
const crossOriginIsolationHeaders = [
  {
    key: "Cross-Origin-Opener-Policy",
    value: "same-origin",
  },
  {
    key: "Cross-Origin-Embedder-Policy",
    value: "require-corp",
  },
];

const developmentConfig: NextConfig = {
  basePath,
  env: pyodideBundleManifest
    ? { NEXT_PUBLIC_PYODIDE_BUNDLE: pyodideBundleManifest }
    : {},
  skipTrailingSlashRedirect: true,
  headers: async () => [
    {
      source: "/:path*",
      headers: crossOriginIsolationHeaders,
    },
  ],
  webpack: (config, { isServer, webpack }) => {
    // Allow Web Workers using the `new Worker(new URL(..., import.meta.url))` pattern
    config.output.workerPublicPath = `${basePath}/_next/`;
    config.experiments.outputModule = true;
    if (!isServer) {
      config.output.module = true;
      config.output.library = {
        type: "assign",
        name: ["globalThis", "_N_E"],
      };
    } else {
      config.output.module = false;
    }
    // Module workers cannot use webpack's default importScripts chunk loader.
    config.optimization.splitChunks = false;
    if (!isServer) {
      // Pyodide's universal loader guards these imports behind its Node runtime check.
      config.plugins.push(
        new webpack.IgnorePlugin({ resourceRegExp: /^(?:node:|ws$)/ }),
      );
    }
    // Pyodide 314's published bundle omitted its upstream webpackIgnore comment.
    config.ignoreWarnings = [
      ...(config.ignoreWarnings ?? []),
      {
        module: /[\\/]node_modules[\\/]pyodide[\\/]pyodide\.mjs$/,
        message:
          /^Critical dependency: the request of a dependency is an expression$/,
      },
    ];
    return config;
  },
};

export default developmentConfig;
