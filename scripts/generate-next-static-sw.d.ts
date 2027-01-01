export function buildNextStaticManifest(
  outDir: string,
  basePath: string
): Promise<string[]>;

export function buildPyodideAssetManifest(
  outDir: string,
  basePath: string,
  pyodideVersion: string
): Promise<string[]>;

export function generateNextStaticServiceWorker(
  outDir: string,
  basePath: string,
  pyodideVersion: string
): Promise<void>;
