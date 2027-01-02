/** Defines pure, testable URL predicates that mirror service-worker caching policy. */
const PYODIDE_RUNTIME_PREFIX = "https://cdn.jsdelivr.net/pyodide/";

/** Returns whether a URL is below a directory of this deployment. */
function isInDeploymentDirectory(
  url: string,
  origin: string,
  basePath: string,
  directory: string,
): boolean {
  try {
    const parsedUrl = new URL(url);
    const normalizedBasePath = basePath.replace(/^\/+|\/+$/g, "");
    const deploymentPath = normalizedBasePath ? `/${normalizedBasePath}/` : "/";

    return (
      parsedUrl.origin === origin &&
      parsedUrl.pathname.startsWith(`${deploymentPath}${directory}/`)
    );
  } catch {
    return false;
  }
}

/**
 * Returns whether a URL is an immutable Pyodide asset: a versioned runtime file on the
 * CDN or a content-addressed file in this deployment's `pyodide-bundle` directory.
 */
export function isPyodideAsset(
  url: string,
  origin: string,
  basePath = "",
): boolean {
  return (
    url.startsWith(PYODIDE_RUNTIME_PREFIX) ||
    isInDeploymentDirectory(url, origin, basePath, "pyodide-bundle")
  );
}

/** Returns whether a same-origin URL targets a Next.js static asset. */
export function isNextStaticAsset(
  url: string,
  origin: string,
  basePath = "",
): boolean {
  return isInDeploymentDirectory(url, origin, basePath, "_next/static");
}
