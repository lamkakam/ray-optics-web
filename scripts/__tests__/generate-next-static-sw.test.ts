import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  buildNextStaticManifest,
  buildPyodideAssetManifest,
  generateNextStaticServiceWorker,
} from "../generate-next-static-sw";

describe("generate-next-static-sw", () => {
  async function fixture(): Promise<string> {
    const outDir = await mkdtemp(path.join(tmpdir(), "next-static-sw-"));
    await mkdir(path.join(outDir, "_next/static/chunks"), { recursive: true });
    await mkdir(path.join(outDir, "_next/static/css"), { recursive: true });
    await writeFile(path.join(outDir, "_next/static/chunks/z'chunk.js"), "z");
    await writeFile(path.join(outDir, "_next/static/css/a file.css"), "a");
    await writeFile(
      path.join(outDir, "pyodide-sw.js"),
      "const NEXT_STATIC_MANIFEST = /* __NEXT_STATIC_MANIFEST__ */ [];\n" +
        "const PYODIDE_ASSET_MANIFEST = /* __PYODIDE_ASSET_MANIFEST__ */ [];\n"
    );
    await mkdir(path.join(outDir, "pyodide-bundle/hash"), { recursive: true });
    await writeFile(path.join(outDir, "pyodide-bundle/bundle-hash.json"), "{}");
    await writeFile(path.join(outDir, "pyodide-bundle/hash/a.whl"), "a");
    return outDir;
  }

  const runtimeUrls = [
    "https://cdn.jsdelivr.net/pyodide/vfixture/full/pyodide.asm.mjs",
    "https://cdn.jsdelivr.net/pyodide/vfixture/full/pyodide.asm.wasm",
  ];

  it("generates a deterministic, base-path-aware, safely escaped manifest", async () => {
    const outDir = await fixture();

    await generateNextStaticServiceWorker(
      outDir,
      "/ray-optics-web/",
      "fixture"
    );

    const worker = await readFile(path.join(outDir, "pyodide-sw.js"), "utf8");
    expect(worker).toContain(
      JSON.stringify([
        "/ray-optics-web/_next/static/chunks/z'chunk.js",
        "/ray-optics-web/_next/static/css/a%20file.css",
      ])
    );
    expect(worker).toContain(
      JSON.stringify([
        "/ray-optics-web/pyodide-bundle/bundle-hash.json",
        "/ray-optics-web/pyodide-bundle/hash/a.whl",
        ...runtimeUrls,
      ])
    );
  });

  it("lists the Pyodide bundle and matching runtime files", async () => {
    await expect(
      buildPyodideAssetManifest(await fixture(), "", "fixture")
    ).resolves.toEqual([
      "/pyodide-bundle/bundle-hash.json",
      "/pyodide-bundle/hash/a.whl",
      ...runtimeUrls,
    ]);
  });

  it("fails when the Pyodide bundle was not exported", async () => {
    const outDir = await mkdtemp(path.join(tmpdir(), "next-static-sw-"));
    await expect(
      buildPyodideAssetManifest(outDir, "", "fixture")
    ).rejects.toThrow("out/pyodide-bundle");
  });

  it.each(["__NEXT_STATIC_MANIFEST__", "__PYODIDE_ASSET_MANIFEST__"])(
    "fails when the worker template lacks %s",
    async (marker) => {
      const outDir = await fixture();
      const workerPath = path.join(outDir, "pyodide-sw.js");
      const template = await readFile(workerPath, "utf8");
      await writeFile(workerPath, template.replace(marker, "missing"));

      await expect(
        generateNextStaticServiceWorker(outDir, "", "fixture")
      ).rejects.toThrow(marker);
    }
  );

  it("returns sorted URLs regardless of filesystem enumeration order", async () => {
    const outDir = await fixture();
    await expect(buildNextStaticManifest(outDir, "")).resolves.toEqual([
      "/_next/static/chunks/z'chunk.js",
      "/_next/static/css/a%20file.css",
    ]);
  });

  it("fails when the static output is absent or empty", async () => {
    const missingOut = await mkdtemp(path.join(tmpdir(), "next-static-sw-missing-"));
    await expect(buildNextStaticManifest(missingOut, "")).rejects.toThrow(
      "out/_next/static"
    );

    const emptyOut = await mkdtemp(path.join(tmpdir(), "next-static-sw-empty-"));
    await mkdir(path.join(emptyOut, "_next/static"), { recursive: true });
    await expect(buildNextStaticManifest(emptyOut, "")).rejects.toThrow(
      "no files"
    );
  });
});
