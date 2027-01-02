import { isNextStaticAsset, isPyodideAsset } from "../swCachePolicy";

describe("isNextStaticAsset", () => {
  const origin = "https://example.com";

  it("recognizes same-origin Next static assets with or without a base path", () => {
    expect(
      isNextStaticAsset(
        "https://example.com/_next/static/chunks/app.js",
        origin,
      ),
    ).toBe(true);
    expect(
      isNextStaticAsset(
        "https://example.com/ray-optics-web/_next/static/css/app.css",
        origin,
        "/ray-optics-web",
      ),
    ).toBe(true);
  });

  it("does not treat an unrelated same-origin path as a static asset when a base path is configured", () => {
    expect(
      isNextStaticAsset(
        "https://example.com/ray-optics-web/app.js",
        origin,
        "/ray-optics-web",
      ),
    ).toBe(false);
  });

  it("normalizes all leading and trailing base-path slashes without removing internal slashes", () => {
    expect(
      isNextStaticAsset(
        "https://example.com/ray-optics-web/_next/static/chunks/app.js",
        origin,
        "///ray-optics-web///",
      ),
    ).toBe(true);
    expect(
      isNextStaticAsset(
        "https://example.com/ray//optics/_next/static/chunks/app.js",
        origin,
        "/ray//optics/",
      ),
    ).toBe(true);
  });

  it("rejects cross-origin URLs and lookalike paths", () => {
    expect(
      isNextStaticAsset(
        "https://other.example/_next/static/chunks/app.js",
        origin,
      ),
    ).toBe(false);
    expect(
      isNextStaticAsset(
        "https://example.com/_next/static-lookalike/app.js",
        origin,
      ),
    ).toBe(false);
    expect(
      isNextStaticAsset(
        "https://example.com/api/_next/static/chunks/app.js?redirect=1",
        origin,
      ),
    ).toBe(false);
  });
});

describe("isPyodideAsset", () => {
  const origin = "https://example.com";

  it("recognizes versioned Pyodide runtime files on the CDN", () => {
    expect(
      isPyodideAsset(
        "https://cdn.jsdelivr.net/pyodide/v314.0.0/full/pyodide.asm.wasm",
        origin,
      ),
    ).toBe(true);
  });

  it("recognizes every bundle file with or without a base path", () => {
    expect(
      isPyodideAsset(
        "https://example.com/pyodide-bundle/bundle-hash.json",
        origin,
      ),
    ).toBe(true);
    expect(
      isPyodideAsset(
        "https://example.com/ray-optics-web/pyodide-bundle/hash/python_stdlib.zip",
        origin,
        "/ray-optics-web/",
      ),
    ).toBe(true);
  });

  it.each([
    "https://cdn.jsdelivr.net/npm/lodash@4.17.21/lodash.min.js",
    "https://example.com/?from=https://cdn.jsdelivr.net/pyodide/",
    "https://pypi.org/pypi/rayoptics/json",
    "https://other.example/ray-optics-web/pyodide-bundle/hash/a.whl",
    "https://example.com/other-app/pyodide-bundle/hash/a.whl",
    "https://example.com/ray-optics-web/pyodide-bundle-lookalike/a.whl",
    "https://example.com/ray-optics-web/rayoptics_web_utils.whl",
    "https://example.com/ray-optics-web/app.js",
    "/index.html",
  ])("rejects %s", (url) => {
    expect(isPyodideAsset(url, origin, "/ray-optics-web")).toBe(false);
  });
});
