import { createHash, webcrypto } from "node:crypto";
import { mkdtemp, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";

import { writeBundle } from "../scripts/build-pyodide-bundle";

const PYODIDE_CACHE = "pyodide-cache-v1.4";
const RUNTIME_URL =
  "https://cdn.jsdelivr.net/pyodide/v314.0.0/full/pyodide.asm.wasm";
const bundleUrl = (file: string) =>
  `https://example.com/ray-optics-web/pyodide-bundle/${file}`;
const hashPrefix = (body: string) =>
  createHash("sha256").update(body).digest("hex").slice(0, 16);
/** Returns the content-addressed bundle path of a file, as the bundle build names it. */
const hashedFile = (file: string, body: string) =>
  `${hashPrefix(body)}/${file}`;

type WorkerHandler = (event: {
  readonly data?: unknown;
  readonly request: { readonly url: string };
  waitUntil(promise: Promise<unknown>): void;
  respondWith(promise: Promise<MockResponse>): void;
}) => void;

class MockResponse {
  constructor(
    readonly body: string,
    readonly ok = true,
  ) {}

  clone(): MockResponse {
    return new MockResponse(this.body, this.ok);
  }

  async json(): Promise<unknown> {
    return JSON.parse(this.body);
  }

  async arrayBuffer(): Promise<Uint8Array> {
    return Buffer.from(this.body);
  }
}

class MockCache {
  readonly entries = new Map<string, MockResponse>();
  readonly added: string[][] = [];

  async addAll(urls: string[]): Promise<void> {
    this.added.push([...urls]);
    urls.forEach((url) => this.entries.set(url, new MockResponse(url)));
  }

  async match(
    request: { readonly url: string } | string,
  ): Promise<MockResponse | undefined> {
    return this.entries.get(
      typeof request === "string" ? request : request.url,
    );
  }

  async put(
    request: { readonly url: string } | string,
    response: MockResponse,
  ): Promise<void> {
    this.entries.set(
      typeof request === "string" ? request : request.url,
      response,
    );
  }

  async keys(): Promise<{ readonly url: string }[]> {
    return [...this.entries.keys()].map((url) => ({ url }));
  }

  async delete(request: { readonly url: string }): Promise<boolean> {
    return this.entries.delete(request.url);
  }
}

class MockCaches {
  readonly stores = new Map<string, MockCache>();
  readonly deleted: string[] = [];

  async open(name: string): Promise<MockCache> {
    const cache = this.stores.get(name) ?? new MockCache();
    this.stores.set(name, cache);
    return cache;
  }

  async keys(): Promise<string[]> {
    return [...this.stores.keys()];
  }

  async delete(name: string): Promise<boolean> {
    this.deleted.push(name);
    return this.stores.delete(name);
  }

  async match(request: {
    readonly url: string;
  }): Promise<MockResponse | undefined> {
    for (const cache of this.stores.values()) {
      const response = await cache.match(request);
      if (response) return response;
    }
    return undefined;
  }
}

function createWindowClient(url: string) {
  return {
    url,
    navigate: jest.fn(async () => undefined),
  };
}

async function loadWorker(
  manifest: string[],
  caches = new MockCaches(),
  windowClients: ReturnType<typeof createWindowClient>[] = [],
  pyodideManifest: string[] = [],
) {
  const handlers = new Map<string, WorkerHandler>();
  const source = (
    await readFile(path.join(process.cwd(), "public/pyodide-sw.js"), "utf8")
  )
    .replace("/* __NEXT_STATIC_MANIFEST__ */ []", JSON.stringify(manifest))
    .replace(
      "/* __PYODIDE_ASSET_MANIFEST__ */ []",
      JSON.stringify(pyodideManifest),
    );
  const fetchMock = jest.fn<
    Promise<MockResponse>,
    [{ readonly url: string } | string]
  >(async () => new MockResponse("network"));
  const self = {
    location: { origin: "https://example.com" },
    registration: { scope: "https://example.com/ray-optics-web/" },
    clients: {
      claim: jest.fn(async () => undefined),
      matchAll: jest.fn(async () => windowClients),
    },
    skipWaiting: jest.fn(async () => undefined),
    addEventListener: (type: string, handler: WorkerHandler) =>
      handlers.set(type, handler),
  };
  vm.runInNewContext(source, {
    self,
    caches,
    fetch: fetchMock,
    URL,
    Promise,
    Response: MockResponse,
    Uint8Array,
    crypto: webcrypto,
  });
  return { caches, fetchMock, handlers, self };
}

async function dispatch(
  worker: Awaited<ReturnType<typeof loadWorker>>,
  type: string,
  url = "",
  data?: unknown,
) {
  const pending: Promise<unknown>[] = [];
  let response: Promise<MockResponse> | undefined;
  worker.handlers.get(type)?.({
    data,
    request: { url },
    waitUntil: (promise) => {
      pending.push(promise);
    },
    respondWith: (promise) => {
      response = promise;
    },
  });
  // A fetch handler extends its lifetime only once the response is available.
  await response?.catch(() => undefined);
  await Promise.all(pending);
  return response;
}

describe("pyodide service worker", () => {
  it("precaches the complete generated manifest during installation", async () => {
    const manifest = [
      "/ray-optics-web/_next/static/a.js",
      "/ray-optics-web/_next/static/b.css",
    ];
    const worker = await loadWorker(manifest);
    await dispatch(worker, "install");
    expect((await worker.caches.open("next-static-assets")).added).toEqual([
      manifest,
    ]);
  });

  it("does not create or runtime-fill the Next static cache for an empty manifest", async () => {
    const worker = await loadWorker([]);
    const staticUrl =
      "https://example.com/ray-optics-web/_next/static/development.js";

    await dispatch(worker, "install");
    const response = await dispatch(worker, "fetch", staticUrl);

    expect(response).toBeUndefined();
    expect(worker.fetchMock).not.toHaveBeenCalled();
    expect(worker.caches.stores.has("next-static-assets")).toBe(false);
    expect(worker.self.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it("keeps the Pyodide runtime and bundle cache-first in development", async () => {
    const caches = new MockCaches();
    const cache = await caches.open(PYODIDE_CACHE);
    const urls = [
      RUNTIME_URL,
      bundleUrl("bundle-hash.json"),
      bundleUrl("hash/python_stdlib.zip"),
      bundleUrl("hash/rayoptics.whl"),
    ];
    await Promise.all(
      urls.map((url) => cache.put(url, new MockResponse(`cached:${url}`))),
    );
    const worker = await loadWorker([], caches);

    for (const url of urls) {
      await expect(dispatch(worker, "fetch", url)).resolves.toMatchObject({
        body: `cached:${url}`,
      });
    }
    expect(worker.fetchMock).not.toHaveBeenCalled();
    expect(worker.caches.stores.has("next-static-assets")).toBe(false);
  });

  it("stores successful Pyodide responses and leaves failures uncached", async () => {
    const worker = await loadWorker(["/ray-optics-web/_next/static/a.js"]);
    const goodUrl = bundleUrl(hashedFile("good.whl", "wheel"));
    const badUrl = bundleUrl(hashedFile("bad.whl", "missing"));
    worker.fetchMock
      .mockResolvedValueOnce(new MockResponse("wheel"))
      .mockResolvedValueOnce(new MockResponse("missing", false))
      .mockResolvedValueOnce(new MockResponse("runtime"));

    await dispatch(worker, "fetch", goodUrl);
    await dispatch(worker, "fetch", badUrl);
    await dispatch(worker, "fetch", RUNTIME_URL);

    const cache = await worker.caches.open(PYODIDE_CACHE);
    expect([...cache.entries.keys()]).toEqual([goodUrl, RUNTIME_URL]);
    await expect(cache.match(goodUrl)).resolves.toMatchObject({
      body: "wheel",
    });
  });

  it.each([
    hashedFile("rayoptics.whl", "wheel"),
    `bundle-${hashPrefix("manifest")}.json`,
    "unhashed.whl",
  ])(
    "does not store unexpected content for %s and recovers on the next request",
    async (file) => {
      const worker = await loadWorker(["/ray-optics-web/_next/static/a.js"]);
      const url = bundleUrl(file);
      const fallback = new MockResponse("<html>fallback</html>");
      worker.fetchMock.mockResolvedValueOnce(fallback);

      await expect(dispatch(worker, "fetch", url)).resolves.toBe(fallback);

      const cache = await worker.caches.open(PYODIDE_CACHE);
      expect([...cache.entries.keys()]).toEqual([]);
      await expect(dispatch(worker, "fetch", url)).resolves.toMatchObject({
        body: "network",
      });
    },
  );

  it("still responds when the cache cannot be written", async () => {
    const worker = await loadWorker(["/ray-optics-web/_next/static/a.js"]);
    const cache = await worker.caches.open(PYODIDE_CACHE);
    cache.put = async () => {
      throw new Error("out of storage");
    };

    await expect(
      dispatch(worker, "fetch", bundleUrl(hashedFile("a.whl", "network"))),
    ).resolves.toMatchObject({ body: "network" });
  });

  it.each([
    "https://example.com/ray-optics-web/rayoptics_web_utils.whl",
    "https://example.com/other-app/pyodide-bundle/hash/rayoptics.whl",
    "https://other.example/ray-optics-web/pyodide-bundle/hash/rayoptics.whl",
    "https://pypi.org/pypi/rayoptics/json",
  ])("does not intercept %s", async (url) => {
    const worker = await loadWorker([]);
    await expect(dispatch(worker, "fetch", url)).resolves.toBeUndefined();
  });

  it("keeps a previous deployment asset cache-first when the network would 404", async () => {
    const sharedCaches = new MockCaches();
    const oldUrl = "https://example.com/ray-optics-web/_next/static/old.js";
    const versionA = await loadWorker([oldUrl], sharedCaches);
    await dispatch(versionA, "install");
    const versionB = await loadWorker(
      ["https://example.com/ray-optics-web/_next/static/new.js"],
      sharedCaches,
    );
    versionB.fetchMock.mockResolvedValue(new MockResponse("missing", false));
    await dispatch(versionB, "install");

    const response = await dispatch(versionB, "fetch", oldUrl);
    expect(response).toMatchObject({ body: oldUrl, ok: true });
    expect(versionB.fetchMock).not.toHaveBeenCalled();
  });

  it("runtime-caches only successful Next static responses", async () => {
    const worker = await loadWorker([
      "/ray-optics-web/_next/static/precache.js",
    ]);
    const goodUrl = "https://example.com/ray-optics-web/_next/static/good.js";
    const badUrl = "https://example.com/ray-optics-web/_next/static/bad.js";
    worker.fetchMock
      .mockResolvedValueOnce(new MockResponse("good"))
      .mockResolvedValueOnce(new MockResponse("bad", false));

    await await dispatch(worker, "fetch", goodUrl);
    await await dispatch(worker, "fetch", badUrl);

    const cache = await worker.caches.open("next-static-assets");
    await expect(cache.match(goodUrl)).resolves.toMatchObject({ body: "good" });
    await expect(cache.match(badUrl)).resolves.toBeUndefined();
  });

  it("deletes the legacy Next cache and reloads controlled windows in development", async () => {
    const caches = new MockCaches();
    await caches.open("next-static-assets");
    const clients = [
      createWindowClient("https://example.com/ray-optics-web/optimization"),
      createWindowClient("https://example.com/ray-optics-web/"),
    ];
    const worker = await loadWorker([], caches, clients);

    await dispatch(worker, "activate");

    expect(caches.deleted).toContain("next-static-assets");
    expect(worker.self.clients.claim).toHaveBeenCalledTimes(1);
    expect(worker.self.clients.matchAll).toHaveBeenCalledWith({
      type: "window",
    });
    clients.forEach((client) => {
      expect(client.navigate).toHaveBeenCalledTimes(1);
      expect(client.navigate).toHaveBeenCalledWith(client.url);
    });
  });

  it("does not reload controlled windows when no stale Next cache was removed", async () => {
    const client = createWindowClient("https://example.com/ray-optics-web/");
    const worker = await loadWorker([], new MockCaches(), [client]);

    await dispatch(worker, "activate");

    expect(worker.self.clients.matchAll).not.toHaveBeenCalled();
    expect(client.navigate).not.toHaveBeenCalled();
  });

  it("retains Next and unrelated caches in production while deleting obsolete Pyodide caches", async () => {
    const caches = new MockCaches();
    await caches.open("next-static-assets");
    await caches.open("pyodide-cache-v1.3");
    await caches.open(PYODIDE_CACHE);
    await caches.open("unrelated-cache");
    const worker = await loadWorker(
      ["/ray-optics-web/_next/static/production.js"],
      caches,
    );

    await dispatch(worker, "activate");

    expect(caches.deleted).toEqual(["pyodide-cache-v1.3"]);
    await expect(caches.keys()).resolves.toEqual([
      "next-static-assets",
      PYODIDE_CACHE,
      "unrelated-cache",
    ]);
  });
});

/** Content-addressed packages accumulate unless activation follows the deployment manifest. */
describe("Pyodide asset retention", () => {
  const nextManifest = ["/ray-optics-web/_next/static/a.js"];
  const manifestFor = (file: string) => [
    `/ray-optics-web/pyodide-bundle/${file}`,
    RUNTIME_URL,
  ];

  async function activate(
    caches: MockCaches,
    file: string,
    nextStatic = nextManifest,
  ) {
    const worker = await loadWorker(nextStatic, caches, [], manifestFor(file));
    const cache = await caches.open(PYODIDE_CACHE);
    await cache.put(bundleUrl(file), new MockResponse(file));
    await dispatch(worker, "activate");
    return cache;
  }

  const has = async (cache: MockCache, url: string) =>
    (await cache.match(url)) !== undefined;

  it("keeps the current and previous deployments and deletes older assets", async () => {
    const caches = new MockCaches();
    const cache = await activate(caches, "a.whl");
    const oldRuntime = RUNTIME_URL.replace("314.0.0", "300.0.0");
    await cache.put(RUNTIME_URL, new MockResponse("runtime"));
    await cache.put(oldRuntime, new MockResponse("old runtime"));

    await activate(caches, "b.whl");
    expect(await has(cache, bundleUrl("a.whl"))).toBe(true);
    expect(await has(cache, bundleUrl("b.whl"))).toBe(true);
    expect(await has(cache, oldRuntime)).toBe(false);

    await activate(caches, "c.whl");
    expect(await has(cache, bundleUrl("a.whl"))).toBe(false);
    expect(await has(cache, bundleUrl("b.whl"))).toBe(true);
    expect(await has(cache, bundleUrl("c.whl"))).toBe(true);
    expect(await has(cache, RUNTIME_URL)).toBe(true);
  });

  it("does not forget the previous packages when a deployment leaves them unchanged", async () => {
    const caches = new MockCaches();
    await activate(caches, "a.whl");
    await activate(caches, "b.whl");

    const cache = await activate(caches, "b.whl", [
      "/ray-optics-web/_next/static/app-only-change.js",
    ]);

    expect(await has(cache, bundleUrl("a.whl"))).toBe(true);
  });

  it("does not prune in development, where no manifest is generated", async () => {
    const caches = new MockCaches();
    const cache = await caches.open(PYODIDE_CACHE);
    await cache.put(bundleUrl("a.whl"), new MockResponse("a"));

    await dispatch(await loadWorker([], caches), "activate");

    expect(await has(cache, bundleUrl("a.whl"))).toBe(true);
  });

  it("still takes control when pruning fails", async () => {
    const caches = new MockCaches();
    const cache = await caches.open(PYODIDE_CACHE);
    cache.keys = async () => {
      throw new Error("storage failure");
    };
    const worker = await loadWorker(
      nextManifest,
      caches,
      [],
      manifestFor("a.whl"),
    );

    await dispatch(worker, "activate");

    expect(worker.self.clients.claim).toHaveBeenCalledTimes(1);
  });
});

/** The first visit can download packages before the service worker controls the page. */
describe("caching missing Pyodide assets on request", () => {
  const message = { type: "cache-pyodide-assets" };

  it("stores only manifest assets that are not cached yet", async () => {
    const caches = new MockCaches();
    const cache = await caches.open(PYODIDE_CACHE);
    await cache.put(RUNTIME_URL, new MockResponse("existing"));
    const file = hashedFile("a.whl", "network");
    const worker = await loadWorker(
      ["/ray-optics-web/_next/static/a.js"],
      caches,
      [],
      [`/ray-optics-web/pyodide-bundle/${file}`, RUNTIME_URL],
    );

    await dispatch(worker, "message", "", message);

    expect(worker.fetchMock.mock.calls).toEqual([[bundleUrl(file)]]);
    await expect(cache.match(bundleUrl(file))).resolves.toMatchObject({
      body: "network",
    });
  });

  it("continues after unavailable or unexpected assets and does not cache them", async () => {
    const files = ["offline", "missing", "replaced", "good"].map((body) =>
      hashedFile(`${body}.whl`, body),
    );
    const worker = await loadWorker(
      ["/ray-optics-web/_next/static/a.js"],
      new MockCaches(),
      [],
      files.map((file) => `/ray-optics-web/pyodide-bundle/${file}`),
    );
    worker.fetchMock
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(new MockResponse("missing", false))
      .mockResolvedValueOnce(new MockResponse("<html>fallback</html>"))
      .mockResolvedValueOnce(new MockResponse("good"));

    await dispatch(worker, "message", "", message);

    const cache = await worker.caches.open(PYODIDE_CACHE);
    expect([...cache.entries.keys()]).toEqual([
      bundleUrl(hashedFile("good.whl", "good")),
    ]);
  });

  it("accepts every file named by the bundle build", async () => {
    const outDir = await mkdtemp(path.join(tmpdir(), "pyodide-sw-"));
    await writeBundle({
      outDir,
      lockInfo: {},
      stdlib: Buffer.from("stdlib"),
      packages: [
        {
          entry: { name: "demo", file_name: "demo.whl" },
          bytes: Buffer.from("wheel"),
        },
      ],
    });
    const files = (
      await readdir(outDir, { recursive: true, withFileTypes: true })
    )
      .filter((entry) => entry.isFile())
      .map((entry) =>
        path.relative(outDir, path.join(entry.parentPath, entry.name)),
      );
    const worker = await loadWorker(
      ["/ray-optics-web/_next/static/a.js"],
      new MockCaches(),
      [],
      files.map((file) => `/ray-optics-web/pyodide-bundle/${file}`),
    );
    worker.fetchMock.mockImplementation(async (request) => {
      const url = typeof request === "string" ? request : request.url;
      const file = url.slice(bundleUrl("").length);
      return new MockResponse(await readFile(path.join(outDir, file), "utf8"));
    });

    await dispatch(worker, "message", "", message);

    const cache = await worker.caches.open(PYODIDE_CACHE);
    expect(files).toHaveLength(3);
    expect([...cache.entries.keys()].sort()).toEqual(
      files.map(bundleUrl).sort(),
    );
  });

  it("ignores unrelated messages", async () => {
    const worker = await loadWorker(
      [],
      new MockCaches(),
      [],
      ["/ray-optics-web/pyodide-bundle/a.whl"],
    );

    await dispatch(worker, "message", "", { type: "other" });
    await dispatch(worker, "message");

    expect(worker.fetchMock).not.toHaveBeenCalled();
  });
});
