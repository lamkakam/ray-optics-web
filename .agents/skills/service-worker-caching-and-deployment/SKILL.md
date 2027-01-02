---
name: service-worker-caching-and-deployment
description: Maintain, diagnose, or change ray-optics-web service-worker caching and GitHub Pages deployment. Use for cache names or versions, Pyodide runtime and package-bundle caching, retained Next.js build assets, service-worker registration or lifecycle, precache-manifest generation, base-path handling, stale/open-tab failures, static export artifacts, CI builds, or Pages deployment workflow changes.
---

# Service Worker Caching and Deployment

Read the relevant source and adjacent `.md` specifications before planning or editing. Also read `commands-for-development`; follow repository TDD, feature-branch, validation, and spec-update rules.

## Understand the architecture

Treat `public/pyodide-sw.js` as a source template. Next copies it to `out/pyodide-sw.js`; `postbuild` then runs `scripts/generate-next-static-sw.js` before license generation. The generator recursively lists `out/_next/static`, produces sorted URL-encoded URLs prefixed by `NEXT_PUBLIC_BASE_PATH`, does the same for `out/pyodide-bundle` plus the CDN runtime files, and replaces only the two manifest markers in the deployed copy. Missing/empty output or a missing marker must fail the build.

Keep these cache classes separate:

- `pyodide-cache-v1.4`: cache-first Pyodide CDN runtime files and the same-origin, content-addressed `pyodide-bundle/` directory built by `scripts/build-pyodide-bundle.js`. Activation prunes it to the current and previous deployments' manifests. Its suffix versions the cache schema and policy only. Never bump it for a release, a package change, or a Pyodide upgrade: those get new URLs, and a bump makes users redownload everything. Follow the versioning policy in `public/pyodide-sw.js.md`.
- `next-static-assets`: stable, non-expiring cache for same-origin, scope/base-path-prefixed `_next/static` files. Never version or delete it during normal deployment. Each deployment adds its content-hashed files so an older open tab can still load chunks after Pages replaces the artifact. Browser storage eviction is the retention limit.

Cached responses are never revalidated, so only URLs whose content cannot change may be cached. Do not put HTML, route `.txt` payloads, or other mutable resources in either cache; new tabs must receive the current deployment. For matching behavior, keep `src/shared/lib/config/swCachePolicy.ts` and worker tests aligned with the worker implementation.

## Preserve lifecycle guarantees

- During `install`, open `next-static-assets`, precache the entire generated manifest, and wait for completion before `skipWaiting`.
- During `activate`, delete only obsolete names beginning with `pyodide-cache-`, and prune the current Pyodide cache to the current and previous manifests without letting a pruning error block activation; retain the current Pyodide cache, `next-static-assets`, and unrelated caches, then claim clients.
- For an in-scope same-origin `_next/static` fetch, check `next-static-assets` first. On a miss, fetch and cache only an `ok` response. Return failed responses without caching them.
- For the Pyodide CDN runtime and `pyodide-bundle/` files, retain cache-first behavior in the current Pyodide cache. Store a bundle file only when its SHA-256 matches the hash in its path; a wrong cached package would prevent every later start.
- On a `cache-pyodide-assets` message, store manifest assets that are still missing. The page sends it after startup because a first visit downloads packages before the worker takes control. Do not precache the bundle during `install`.
- Ignore unrelated requests so normal browser/network behavior handles mutable application content.
- Register `${NEXT_PUBLIC_BASE_PATH}/pyodide-sw.js` with `updateViaCache: "none"`; this makes app loads check the newly generated worker manifest instead of an HTTP-cached script.

## Understand deployment

Deployments are fully client-side and have no backend. Read
[`DEPLOYMENT.md`](../../../DEPLOYMENT.md) for release outputs, tag protection,
environments, and retry behavior:

1. A push of a tag matching `v[0-9]+.[0-9]+.[0-9]+` triggers both `.github/workflows/deploy.yml` and `.github/workflows/release.yml`. A push to `main` alone does not deploy. GitHub Pages deployments are serialized and are not cancelled in progress.
2. Both workflows check out the tagged commit with full history and fetch `main`. They require `git merge-base --is-ancestor HEAD origin/main` before installing dependencies or building. Current and older `main` ancestors are allowed; fetch failures and unmerged commits stop the workflow.
3. The jobs install Node and Python, initialize `src/python/.venv`, build the local wheel, and run `npm ci`.
4. The GitHub Pages build uses `NEXT_PUBLIC_BASE_PATH=/ray-optics-web`; `postbuild` injects the manifest and writes license reports into `out`. The workflow uploads only `out` as a uniquely named Pages artifact, then deploys it.
5. The release workflow runs the CI checks and a root-path build, prepares the release archive and Cloudflare directory, and uploads them before downstream publication and deployment. Preserve the build's exported artifact names on downstream retries; rerun the full workflow if those artifacts have expired. Existing releases receive a replacement archive on retry.

Every PR targeting `main` runs `.github/workflows/ci.yml`. Its `changes` job uses
read permissions to classify files; `validate` runs checks and the base-path
production build for any non-Markdown change, with conditional Python testing.
The required `ci` job always evaluates detection and validation, accepting only
successful validation or an intentional Markdown-only skip after successful
detection. Preserve this single check's name and GitHub Actions identity. A
Markdown-only PR runs the gate but skips validation and the build.

The active tag rulesets in `.github/rulesets/` target `refs/tags/v*`. Only
repository administrators bypass creation restrictions; updates and deletions
have no bypass actors, so corrections require a new version tag. Keep the two
rulesets separate and preserve `main-protection`, its zero-review requirement,
and environment policies. Administrators must tag a merged commit; after a
squash merge, use the resulting commit on `main`. A tag runs the workflow files
from its target commit, so older ancestors may predate the ancestry guards.

## Change safely with TDD

For application behavior changes, add failing tests before implementation.
Configuration-only workflow changes do not require TDD. Use these existing suites
when changing service-worker behavior:

- `src/shared/lib/config/__tests__/swCachePolicy.test.ts`: URL origin, exact path, and base-path classification.
- `scripts/__tests__/build-pyodide-bundle.test.ts`: content addressing, reproducible compiled archives, and package pins.
- `scripts/__tests__/generate-next-static-sw.test.ts`: deterministic enumeration, URL escaping, base paths, injection, and failure modes.
- `__tests__/pyodide-sw.test.ts`: install, fetch, runtime caching, multi-deployment retention, pruning, gap filling, and activation cleanup.
- `src/shared/hooks/__tests__/useServiceWorkerRegistration.test.ts`: registration URL and options, and gap-filling requests.

When changing source, update its adjacent specification. Review `package.json.md` for postbuild ordering, `public/pyodide-sw.js.md` for cache policy, and `scripts/generate-next-static-sw.js.md` for generation behavior.

## Verify changes

Run:

```bash
npm run test
npm run type-check
npm run lint
```

Before `npm run build`, activate `src/python/.venv` and verify `pip`, `pip3`, `python`, and `python3` all resolve inside it, as required by `AGENTS.md`. Build with the deployment base path when validating Pages-specific URLs:

```bash
source src/python/.venv/bin/activate
which pip
which pip3
which python
which python3
NEXT_PUBLIC_BASE_PATH=/ray-optics-web npm run build
```

After building, inspect `out/pyodide-sw.js` and compare its manifests exactly against every file beneath `out/_next/static` and `out/pyodide-bundle`. Confirm the source template still contains both markers and was not deployment-modified. For retention changes, simulate two manifests sharing the same cache and prove a version-A hashed asset remains retrievable after version B installs while its network response would fail.

Never push to `main`; use a feature branch and a PR for human approval.
