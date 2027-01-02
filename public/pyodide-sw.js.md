# `public/pyodide-sw.js`

## Purpose

Service-worker template providing cache-first delivery for immutable Pyodide and Next.js build assets. The post-build generator replaces two manifest markers in the deployed `out/pyodide-sw.js`; the source template itself remains reusable across builds.

## Caches

| Cache | Contents | Retention |
| --- | --- | --- |
| `pyodide-cache-v1.4` | Pyodide runtime files from `cdn.jsdelivr.net/pyodide/` and every file in this deployment's `pyodide-bundle/` directory | Current and previous deployments |
| `next-static-assets` | Content-hashed `_next/static` files | Every deployment, until the browser evicts storage |

Only immutable URLs may enter a cache, because cached responses are never revalidated. Bundle paths contain a hash of the file's content and runtime paths contain the Pyodide version, so a changed file always has a new URL. Never place a mutable file, or a file whose name can stay the same while its content changes, in `pyodide-bundle/` or `_next/static`. 
Before storing a bundle file, the worker compares its SHA-256 with the hash in its path and discards a response that differs, for example an HTML fallback page served with status 200. The page still receives that response, but the next request goes to the network again. This check is required: the Pyodide lockfile carries the SHA-256 of each package and the browser rejects a package that does not match, so a wrong cached package would prevent every later start. Runtime files from the CDN have no hash in their path and are stored without this check.

Keep the bundle out of `_next/static`: that directory is fully downloaded during service-worker installation and is never pruned.

## Request policy

| Request | Policy |
| --- | --- |
| Pyodide runtime on the CDN | Cache first in the Pyodide cache |
| `<scope>/pyodide-bundle/**` (manifest, standard library, packages) | Cache first in the Pyodide cache |
| `<scope>/_next/static/**` in production | Cache first in the Next cache |
| `<scope>/_next/static/**` in development | Not intercepted |
| Everything else, including HTML, route payloads, other CDN paths, and other apps on the same origin | Not intercepted |

On a cache miss the worker uses the network and stores only successful responses, subject to the content check above. `src/shared/lib/config/swCachePolicy.ts` mirrors the URL predicates and must stay aligned.

## Cache versioning policy

The suffix of `pyodide-cache-v<version>` versions the cache's schema and policy, not its contents, the application, or the service-worker script. Activation deletes every other cache whose name begins with `pyodide-cache-`, so a bump makes every user download the runtime and all packages again (about 45 MB).

Do **not** bump it when:

- the application is released;
- `rayoptics_web_utils`, RayOptics, or any other bundled package changes;
- the Pyodide version changes.

Those changes produce new URLs, users download only the files that changed, and pruning removes the superseded ones.

Bump it when:

- the meaning or format of stored entries changes, including the retained-manifest record;
- the set of cached hosts or paths changes so that existing entries can never be used or pruned correctly;
- a released worker stored wrong content under a URL that stays in use.

To bump it, change `PYODIDE_CACHE_NAME`, this document, and the cache-name constant in `__tests__/pyodide-sw.test.ts`. Increase the minor number for policy changes and the major number for a redesign of the caching strategy. Never reuse an earlier version.

`next-static-assets` is deliberately unversioned. Never rename or delete it during a deployment, because already-open tabs may still lazy-load older chunks.

| Version | Change |
| --- | --- |
| `v1.4` | Replaced per-package CDN and PyPI entries with the same-origin content-addressed bundle and added manifest-based pruning |
| `v1.3` | Cached CDN packages, PyPI metadata and wheels, and the same-origin `rayoptics_web_utils` wheel |

## Cache lifecycle

- **Manifests.** `NEXT_STATIC_MANIFEST` lists this deployment's `_next/static` files. `PYODIDE_ASSET_MANIFEST` lists its bundle files and the matching runtime files. Both are empty in the source template; an empty Next manifest identifies development.
- **Install.** Production installation adds the complete Next manifest to `next-static-assets` before the worker skips waiting. Pyodide assets are not precached, so installation does not compete with startup for bandwidth. Development installation does not open `next-static-assets`.
- **Activate.** The worker deletes obsolete `pyodide-cache-*` caches, prunes the current one, and claims clients. Unrelated caches are retained.
- **Prune.** The worker stores the current and previous deployment's Pyodide manifests under `pyodide-bundle/.retained-manifests` in the Pyodide cache and deletes entries in neither. Keeping the previous deployment lets a page from just before an update still start. A deployment that leaves the Pyodide manifest unchanged does not displace the previous one. Development never prunes. A pruning failure does not block activation.
- **Fill gaps.** After Pyodide is ready, and again when an updated worker takes control, the page sends `{ type: "cache-pyodide-assets" }` (see `src/shared/hooks/useServiceWorkerRegistration.ts`). The worker then stores every manifest asset that is still missing. This covers downloads that began before the worker controlled the page, normally from the browser's HTTP cache rather than the network. Unavailable assets and assets with unexpected content are skipped and retried on the next visit.
- **Development.** Activation deletes a legacy `next-static-assets` cache; when deletion succeeds, it claims clients and reloads each controlled window once by navigating it to its current URL. No windows reload when no stale cache was removed.
