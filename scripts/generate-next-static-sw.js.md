# `scripts/generate-next-static-sw.js`

## Purpose

Generates the deployment-specific service worker manifests after Next.js exports the site.

## Behavior

- Recursively enumerates every file in `out/_next/static` and `out/pyodide-bundle`.
- Converts platform paths to URL-encoded public paths and prefixes `NEXT_PUBLIC_BASE_PATH` when configured.
- Sorts URLs for deterministic output.
- Appends the CDN URLs of the Pyodide runtime files, using the version of the installed `pyodide` package, to the Pyodide asset manifest.
- Replaces both manifest markers in `out/pyodide-sw.js`; `public/pyodide-sw.js` remains an unmodified template.
- Fails when either directory is missing or empty, or when the copied worker lacks an expected marker.

The module exports its manifest builders and generator for unit testing. When invoked directly, it operates on the repository's `out` directory.
