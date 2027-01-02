# `scripts/build-pyodide-bundle.js`

## Purpose

Builds `public/pyodide-bundle`, the same-origin set of Python packages that the Pyodide worker loads. Startup time is dominated by compiling Python sources and parsing glass catalogs on every page load, so this build does both once.

## Inputs

- `scripts/pyodide-bundle.config.json`:
  - `pyodidePackages`: packages taken from the Pyodide distribution; their dependencies are resolved from Pyodide's lockfile.
  - `pypiWheels`: exact PyPI wheels with their SHA-256. `omitExtensions` drops files the browser does not need, and `buildOnly` packages take part in the build but are not shipped. A package under the AGPL also declares its `license` and the `sourceUrl` of the shipped version's source archive.
- The Pyodide version, lockfile, and standard library from `node_modules/pyodide`.
- The local wheel in `src/python/dist`, selected by the version in `src/python/pyproject.toml`.
- `scripts/pyodide_bundle_compiler.py`, which documents the archive rewriting rules.

Keep `pypiWheels` versions equal to the pins in `src/python/pyproject.toml` and `src/python/requirements-nodeps.txt`; a unit test checks this.

Archives ship without Python sources, so every AGPL package needs a clear link to its exact source. When adding or updating one, compare the source archive with the wheel and update `sourceUrl`, the README, and the About page; unit tests compare them.

## Behavior

1. Downloads the pinned packages from jsDelivr and PyPI, with up to three attempts, and rejects any SHA-256 mismatch.
2. Loads the unmodified packages in Pyodide under Node and serializes OpticalGlass' parsed catalogs with `rayoptics_web_utils.env.glass_catalogs`. The result ships inside `opticalglass` in place of its spreadsheets and ZemaxGlass' `.agf` files.
3. Rewrites every wheel and the standard library with bytecode, without tests and build inputs. Licenses are kept. Python tracebacks therefore show file names and line numbers but no source lines.
4. Replaces `public/pyodide-bundle` with content-addressed files: `<hash>/<file name>` for archives and one `bundle-<hash>.json` manifest holding the standard library path and the Pyodide lockfile. `<hash>` is the first 16 hexadecimal digits of the file's SHA-256, which the service worker checks before caching.

`next.config.dev.ts` inlines the manifest name into the worker. Restart `next dev` after rebuilding the bundle.

Output is reproducible. Equal inputs produce equal URLs, so a release that changes one package makes users download only that package. This depends on fixed archive timestamps, sorted entries, `PYTHONHASHSEED=0`, compiling each source twice, and compressing inside Pyodide; preserve all of them.

Downloads, parsed catalogs, and compiled archives are cached in `node_modules/.cache/pyodide-bundle` by content, so later builds recompile only what changed. Delete that directory to force a clean build.

## Usage

```bash
npm run build:pyodide-bundle
```

This builds the local wheel first. `npm run dev`, `npm run build`, and `npm run test:e2e` run it automatically. The first run needs access to `cdn.jsdelivr.net` and `files.pythonhosted.org`.

## Exports

`resolvePyodidePackages`, `localWheelName`, `createArchiveCompiler`, `writeBundle`, and `buildPyodideBundle` are exported for unit tests.
