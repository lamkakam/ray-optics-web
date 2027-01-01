const { readdir, readFile, writeFile } = require("node:fs/promises");
const path = require("node:path");

const NEXT_STATIC_PLACEHOLDER = "/* __NEXT_STATIC_MANIFEST__ */ []";
const PYODIDE_ASSET_PLACEHOLDER = "/* __PYODIDE_ASSET_MANIFEST__ */ []";
const PYODIDE_RUNTIME_FILES = ["pyodide.asm.mjs", "pyodide.asm.wasm"];

async function listFiles(directory, root = directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = path.join(directory, entry.name);
      return entry.isDirectory() ? listFiles(entryPath, root) : path.relative(root, entryPath);
    })
  );
  return files.flat();
}

function normalizeBasePath(basePath) {
  const trimmed = basePath.replace(/^\/+|\/+$/g, "");
  return trimmed ? `/${trimmed}` : "";
}

function encodePublicPath(relativePath) {
  return relativePath.split(path.sep).map(encodeURIComponent).join("/");
}

async function listPublicUrls(outDir, directory, basePath) {
  let files;
  try {
    files = await listFiles(path.join(outDir, directory));
  } catch (error) {
    if (error && error.code === "ENOENT") {
      throw new Error(`Expected build directory at ${path.join("out", directory)}`);
    }
    throw error;
  }

  if (files.length === 0) {
    throw new Error(`The ${path.join("out", directory)} directory contains no files`);
  }

  const prefix = normalizeBasePath(basePath);
  return files
    .map((file) => `${prefix}/${directory}/${encodePublicPath(file)}`)
    .sort();
}

async function buildNextStaticManifest(outDir, basePath) {
  return listPublicUrls(outDir, "_next/static", basePath);
}

async function buildPyodideAssetManifest(outDir, basePath, pyodideVersion) {
  const runtimeUrl = `https://cdn.jsdelivr.net/pyodide/v${pyodideVersion}/full`;
  return [
    ...(await listPublicUrls(outDir, "pyodide-bundle", basePath)),
    ...PYODIDE_RUNTIME_FILES.map((file) => `${runtimeUrl}/${file}`),
  ];
}

function injectManifest(template, placeholder, manifest) {
  if (!template.includes(placeholder)) {
    throw new Error(`Service worker template is missing ${placeholder}`);
  }
  return template.replace(placeholder, () => JSON.stringify(manifest));
}

async function generateNextStaticServiceWorker(outDir, basePath, pyodideVersion) {
  const nextStaticManifest = await buildNextStaticManifest(outDir, basePath);
  const pyodideAssetManifest = await buildPyodideAssetManifest(
    outDir,
    basePath,
    pyodideVersion
  );
  const workerPath = path.join(outDir, "pyodide-sw.js");
  const template = await readFile(workerPath, "utf8");
  const worker = injectManifest(template, NEXT_STATIC_PLACEHOLDER, nextStaticManifest);
  await writeFile(
    workerPath,
    injectManifest(worker, PYODIDE_ASSET_PLACEHOLDER, pyodideAssetManifest),
    "utf8"
  );
}

async function readPyodideVersion(projectRoot) {
  const packagePath = path.join(projectRoot, "node_modules/pyodide/package.json");
  return JSON.parse(await readFile(packagePath, "utf8")).version;
}

if (require.main === module) {
  readPyodideVersion(process.cwd()).then((pyodideVersion) =>
    generateNextStaticServiceWorker(
      path.resolve(process.cwd(), "out"),
      process.env.NEXT_PUBLIC_BASE_PATH || "",
      pyodideVersion
    )
  ).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  buildNextStaticManifest,
  buildPyodideAssetManifest,
  generateNextStaticServiceWorker,
};
