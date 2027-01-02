# `package.json`

## Project metadata

The application directly depends on `lru-cache` for its bounded, app-lifetime in-memory analysis-result cache.

The application also depends on the exactly pinned `typebox` 1.x package (not
`@sinclair/typebox` 0.x). Its builders define the optical-model JSON Schemas
once; TypeScript types are inferred from them with `Type.Static`, and the same
schemas are compiled by AJV at the import and WebMCP boundaries. `typebox` 1.x
ships ECMAScript modules only, so `jest.config.ts` transpiles its `.mjs` build
with ts-jest.

Unit tests use the exactly pinned `jsdom` through
`@jest/environment-jsdom-abstract` and `jest.environment.ts`. This replaces
`jest-environment-jsdom`, whose jsdom 26 dependency requires a vulnerable
`parse5` 7.x.

## Build behavior

`npm run build:pyodide-bundle` builds the local Python wheel and then the
precompiled browser packages in `public/pyodide-bundle` (see
`scripts/build-pyodide-bundle.js.md`). `predev`, `prebuild`, and `pretest:e2e`
run it because the worker cannot start without that bundle.

`npm run build` runs the static Next.js export and then executes `postbuild`. Post-build processing runs in this order:

1. Generate the `_next/static` precache manifest and the Pyodide asset manifest in `out/pyodide-sw.js`.
2. Generate the npm third-party license report in `out`.
3. Generate the Python third-party license report in `out` using the project virtual environment.

Both the tracked and deployment npm license reports explicitly exclude the
first-party, private `ray-optics-web` root package by name. Other private
packages remain reportable if they are introduced as third-party dependencies.

Running the manifest generator first ensures a deployment cannot complete without its immutable asset lists.

`npm run prepare:release` replaces `release-dist` with a clean copy of the
root-path export in `out`. It excludes test files and directories,
specification sidecars, and every wheel outside `pyodide-bundle`.

`npm run prepare:cloudflare` applies the same clean-copy policy to
`cloudflare-pages`, then adds Cloudflare Pages' `_headers` file. The generated
headers preserve the cross-origin isolation required for `SharedArrayBuffer`
and grant the same origin access to the Tools API. Run these commands only
after a root-path `npm run build`; the GitHub Pages subpath build is deployed
directly from `out` and must not be used as their input.

## Python type checking

`npm run type-check:python` runs the exactly pinned `pyright` dev dependency
against the internal Python package using the `[tool.pyright]` settings in
`src/python/pyproject.toml`. It requires the initialized Python virtual
environment, because Pyright resolves `rayoptics`, `opticalglass`, NumPy, and
SciPy from `src/python/.venv`. Unlike `npm run type-check`, it does not
regenerate the Python export helpers. CI runs it on every validated pull
request.

## Lint behavior

`npm run lint` regenerates the Python export helpers and then runs Biome with
warnings promoted to errors. Biome applies its stable recommended rules and the
recommended Next.js, React, test, and Playwright domains. Its formatter is
enabled with an 80-column line width, and its CSS parser accepts Tailwind CSS
directives. `npm run lint` still invokes only `biome lint`.

Linting respects `.gitignore` and excludes dependency, build, and coverage
output, `src/python`, `scripts`, and all generated TypeScript under
`src/shared/lib/python-export/generated`. Generated helpers are validated at their
source and generation boundaries instead of linted after generation.

## Formatting behavior

`npm run format` formats JavaScript, TypeScript, and TSX files with Biome and
writes the changes. `npm run format:check` performs the same formatting check
without writing changes. Both scripts disable Biome's JSON, CSS, HTML, and
GraphQL formatters and ignore unknown file types while retaining the exclusions
configured in `biome.json`.
