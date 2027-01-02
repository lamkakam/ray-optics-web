import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
} from "next/constants";

import getNextConfig from "../next.config";
import { findPyodideBundleManifest } from "../next.config.dev";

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

describe("nextConfig", () => {
  const developmentConfig = getNextConfig(PHASE_DEVELOPMENT_SERVER);
  const productionConfig = getNextConfig(PHASE_PRODUCTION_BUILD);

  it("does not configure static export for the development server", () => {
    expect(developmentConfig).not.toHaveProperty("output");
  });

  it("configures static export for production builds", () => {
    expect(productionConfig).toHaveProperty("output", "export");
    expect(productionConfig).not.toHaveProperty("headers");
  });

  it("otherwise preserves the shared development configuration", () => {
    const { headers, ...developmentConfigWithoutHeaders } = developmentConfig;
    const { output, ...productionConfigWithoutOutput } = productionConfig;

    expect(headers).toBeDefined();
    expect(output).toBe("export");
    expect(productionConfigWithoutOutput).toEqual(
      developmentConfigWithoutHeaders,
    );
  });

  it("sets cross-origin isolation headers for every route in dev", async () => {
    await expect(developmentConfig.headers?.()).resolves.toEqual([
      {
        source: "/:path*",
        headers: crossOriginIsolationHeaders,
      },
    ]);
  });
});

describe("findPyodideBundleManifest", () => {
  const createBundle = async (...files: string[]) => {
    const directory = await mkdtemp(path.join(tmpdir(), "pyodide-bundle-"));
    await Promise.all(
      files.map((file) => writeFile(path.join(directory, file), "")),
    );
    return directory;
  };

  it("returns the generated manifest name", async () => {
    const directory = await createBundle("bundle-0123456789abcdef.json");
    expect(findPyodideBundleManifest(directory)).toBe(
      "bundle-0123456789abcdef.json",
    );
  });

  it("returns undefined when the bundle has not been built", async () => {
    const directory = await createBundle();
    expect(findPyodideBundleManifest(directory)).toBeUndefined();
    expect(
      findPyodideBundleManifest(path.join(directory, "missing")),
    ).toBeUndefined();
  });
});
