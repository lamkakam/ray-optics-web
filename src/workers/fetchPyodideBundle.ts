import type { Lockfile } from "pyodide";

/** Location and contents of the generated browser package bundle. */
export interface PyodideBundle {
  /** Absolute directory URL, with a trailing slash, for every relative bundle path. */
  readonly baseUrl: string;
  /** Path of the precompiled standard library relative to `baseUrl`. */
  readonly stdlib: string;
  /** Pyodide lockfile whose package paths are relative to `baseUrl`. */
  readonly lockfile: Lockfile;
}

/**
 * Fetches the manifest written by `scripts/build-pyodide-bundle.js`.
 *
 * Next.js inlines the content-hashed manifest name as `NEXT_PUBLIC_PYODIDE_BUNDLE`, so
 * each deployed worker always requests the exact packages it was built with and the
 * service worker may cache every bundle URL indefinitely.
 *
 * @throws When the application was built without a bundle or the manifest is unavailable.
 */
export async function fetchPyodideBundle(): Promise<PyodideBundle> {
  const manifestName = process.env.NEXT_PUBLIC_PYODIDE_BUNDLE;
  if (!manifestName) {
    throw new Error(
      "The Pyodide bundle is missing. Run `npm run build:pyodide-bundle` and restart Next.js.",
    );
  }
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  const baseUrl = `${self.location.origin}${basePath}/pyodide-bundle/`;
  const response = await fetch(`${baseUrl}${manifestName}`);
  if (!response.ok) {
    throw new Error(
      `Unable to load the Pyodide bundle manifest (HTTP ${response.status})`,
    );
  }
  const manifest = (await response.json()) as Omit<PyodideBundle, "baseUrl">;
  return { ...manifest, baseUrl };
}
