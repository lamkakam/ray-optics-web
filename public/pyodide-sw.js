// Service worker: cache-first for immutable Pyodide and Next.js build assets.
const PYODIDE_CACHE_NAME = "pyodide-cache-v1.4";
const PYODIDE_CACHE_PREFIX = "pyodide-cache-";
const PYODIDE_RUNTIME_PREFIX = "https://cdn.jsdelivr.net/pyodide/";
const NEXT_STATIC_CACHE_NAME = "next-static-assets";
const NEXT_STATIC_MANIFEST = /* __NEXT_STATIC_MANIFEST__ */ [];
const PYODIDE_ASSET_MANIFEST = /* __PYODIDE_ASSET_MANIFEST__ */ [];
const IS_DEVELOPMENT = NEXT_STATIC_MANIFEST.length === 0;

function scopeUrl(relativePath) {
  return new URL(relativePath, self.registration.scope).href;
}

function isPyodideAsset(url) {
  return (
    url.startsWith(PYODIDE_RUNTIME_PREFIX) ||
    url.startsWith(scopeUrl("pyodide-bundle/"))
  );
}

function isNextStaticAsset(url) {
  return url.startsWith(scopeUrl("_next/static/"));
}

function pyodideManifestUrls() {
  return PYODIDE_ASSET_MANIFEST.map(
    (url) => new URL(url, self.location.origin).href,
  );
}

// Bundle paths contain the first 16 hex digits of the file's SHA-256, either as the
// file's directory or in the name of the bundle manifest.
async function hasExpectedContent(url, response) {
  if (url.startsWith(PYODIDE_RUNTIME_PREFIX)) {
    return true;
  }
  const bundlePath = url.slice(scopeUrl("pyodide-bundle/").length);
  const expected = /^(?:bundle-)?([0-9a-f]{16})(?:\/|\.json$)/.exec(
    bundlePath,
  )?.[1];
  const digest = await crypto.subtle.digest(
    "SHA-256",
    await response.arrayBuffer(),
  );
  const actual = Array.from(new Uint8Array(digest).subarray(0, 8), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return actual === expected;
}

// Entries are served without revalidation, so a wrong body, such as an HTML fallback
// page with status 200, must never be stored.
async function storePyodideAsset(url, response) {
  if (response.ok && (await hasExpectedContent(url, response.clone()))) {
    const cache = await caches.open(PYODIDE_CACHE_NAME);
    await cache.put(url, response);
  }
}

// Keeps the current and previous deployments' assets, so a page that loaded just
// before an update can still start, and deletes everything older.
async function pruneObsoletePyodideAssets() {
  const current = pyodideManifestUrls();
  if (current.length === 0) {
    return;
  }

  const cache = await caches.open(PYODIDE_CACHE_NAME);
  const recordUrl = scopeUrl("pyodide-bundle/.retained-manifests");
  const record = await (await cache.match(recordUrl))?.json();
  const isSameDeployment =
    JSON.stringify(record?.current) === JSON.stringify(current);
  const previous =
    (isSameDeployment ? record?.previous : record?.current) ?? [];
  await cache.put(
    recordUrl,
    new Response(JSON.stringify({ current, previous })),
  );

  const retained = new Set([recordUrl, ...current, ...previous]);
  const requests = await cache.keys();
  await Promise.all(
    requests
      .filter((request) => !retained.has(request.url))
      .map((request) => cache.delete(request)),
  );
}

// Fills gaps left by downloads that started before this worker controlled the page.
async function cacheMissingPyodideAssets() {
  const cache = await caches.open(PYODIDE_CACHE_NAME);
  for (const url of pyodideManifestUrls()) {
    try {
      if (await cache.match(url)) {
        continue;
      }
      await storePyodideAsset(url, await fetch(url));
    } catch {
      // Offline or out of storage; the next visit retries.
    }
  }
}

self.addEventListener("install", (event) => {
  if (IS_DEVELOPMENT) {
    event.waitUntil(self.skipWaiting());
    return;
  }

  event.waitUntil(
    caches
      .open(NEXT_STATIC_CACHE_NAME)
      .then((cache) => cache.addAll(NEXT_STATIC_MANIFEST))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then(async (names) => {
      const cacheNamesToDelete = names.filter(
        (name) =>
          (name.startsWith(PYODIDE_CACHE_PREFIX) &&
            name !== PYODIDE_CACHE_NAME) ||
          (IS_DEVELOPMENT && name === NEXT_STATIC_CACHE_NAME),
      );
      const deletionResults = await Promise.all(
        cacheNamesToDelete.map(async (name) => ({
          name,
          deleted: await caches.delete(name),
        })),
      );
      const removedStaleNextAssets = deletionResults.some(
        ({ name, deleted }) => name === NEXT_STATIC_CACHE_NAME && deleted,
      );

      try {
        await pruneObsoletePyodideAssets();
      } catch {
        // Stale entries only cost storage and must not block activation.
      }

      await self.clients.claim();
      if (removedStaleNextAssets) {
        const windowClients = await self.clients.matchAll({ type: "window" });
        await Promise.all(
          windowClients.map((client) => client.navigate(client.url)),
        );
      }
    }),
  );
});

self.addEventListener("fetch", (event) => {
  if (!IS_DEVELOPMENT && isNextStaticAsset(event.request.url)) {
    event.respondWith(
      caches.open(NEXT_STATIC_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(event.request);
        if (cached) {
          return cached;
        }

        const response = await fetch(event.request);
        if (response.ok) {
          await cache.put(event.request, response.clone());
        }
        return response;
      }),
    );
    return;
  }

  if (!isPyodideAsset(event.request.url)) {
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) {
        return cached;
      }

      return fetch(event.request).then((response) => {
        event.waitUntil(
          storePyodideAsset(event.request.url, response.clone()).catch(() => {
            // Out of storage; the next request retries.
          }),
        );
        return response;
      });
    }),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "cache-pyodide-assets") {
    event.waitUntil(cacheMissingPyodideAssets());
  }
});
