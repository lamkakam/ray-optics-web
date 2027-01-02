const { createHash } = require("node:crypto");
const { mkdir, readFile, rename, rm, writeFile } = require("node:fs/promises");
const path = require("node:path");

const bundleConfig = require("./pyodide-bundle.config.json");

const COMPILER_PATH = path.join(__dirname, "pyodide_bundle_compiler.py");
const GLASS_CATALOGS_MODULE =
  "src/python/src/rayoptics_web_utils/env/glass_catalogs.py";
const LOCAL_PACKAGE = "rayoptics-web-utils";
const PREBUILT_CATALOGS_PACKAGE = "opticalglass";
const DOWNLOAD_ATTEMPTS = 3;

function sha256(...values) {
  const hash = createHash("sha256");
  for (const value of values) hash.update(value);
  return hash.digest("hex");
}

/** `public/pyodide-sw.js` checks this prefix before it caches a file; keep both in step. */
const contentDirectory = (bytes) => sha256(bytes).slice(0, 16);

const canonicalName = (name) => name.toLowerCase().replaceAll("_", "-");

async function readIfPresent(filePath) {
  try {
    return await readFile(filePath);
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}

/** Writes through a temporary name so an interrupted build never leaves a partial cache file. */
async function writeAtomically(filePath, bytes) {
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  await writeFile(temporaryPath, bytes);
  await rename(temporaryPath, filePath);
}

async function cached(filePath, produce) {
  const existing = await readIfPresent(filePath);
  if (existing) return existing;
  const bytes = Buffer.from(await produce());
  await writeAtomically(filePath, bytes);
  return bytes;
}

function resolvePyodidePackages(packages, roots) {
  const resolved = new Set();
  const visit = (name) => {
    const key = canonicalName(name);
    if (resolved.has(key)) return;
    const entry = packages[key];
    if (!entry) throw new Error(`Pyodide does not distribute package: ${name}`);
    resolved.add(key);
    entry.depends.forEach(visit);
  };
  roots.forEach(visit);
  return [...resolved].sort();
}

async function localWheelName(pyprojectPath) {
  const pyproject = await readFile(pyprojectPath, "utf8");
  const version = pyproject.match(/^version\s*=\s*"([^"]+)"\s*$/m)?.[1];
  if (!version) {
    throw new Error(`Unable to read project version from ${pyprojectPath}`);
  }
  return `rayoptics_web_utils-${version}-py3-none-any.whl`;
}

async function download(url, expectedSha256) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (sha256(bytes) !== expectedSha256) {
        throw new Error("SHA-256 mismatch");
      }
      return bytes;
    } catch (error) {
      if (attempt === DOWNLOAD_ATTEMPTS) {
        throw new Error(`Unable to download ${url}: ${error.message}`, {
          cause: error,
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
}

function pureWheelEntry(name, version, fileName) {
  return {
    name,
    version,
    file_name: fileName,
    install_dir: "site",
    sha256: "",
    package_type: "package",
    imports: [],
    depends: [],
    unvendored_tests: false,
  };
}

async function collectPackages(projectRoot, lock, pyodideVersion, cacheDir) {
  const pyodideUrl = `https://cdn.jsdelivr.net/pyodide/v${pyodideVersion}/full`;
  const fromUrl = async (url, hash, name) =>
    cached(path.join(cacheDir, "downloads", hash, name), () =>
      download(url, hash),
    );

  const pyodidePackages = resolvePyodidePackages(
    lock.packages,
    bundleConfig.pyodidePackages,
  ).map(async (name) => {
    const entry = lock.packages[name];
    const url = `${pyodideUrl}/${entry.file_name}`;
    return { entry, bytes: await fromUrl(url, entry.sha256, entry.file_name) };
  });
  const pypiPackages = bundleConfig.pypiWheels.map(async (pin) => {
    const fileName = path.posix.basename(pin.url);
    return {
      entry: pureWheelEntry(pin.name, pin.version, fileName),
      bytes: await fromUrl(pin.url, pin.sha256, fileName),
      buildOnly: pin.buildOnly,
      omitExtensions: pin.omitExtensions,
    };
  });
  const loadLocalPackage = async () => {
    const pythonDir = path.join(projectRoot, "src/python");
    const fileName = await localWheelName(
      path.join(pythonDir, "pyproject.toml"),
    );
    return {
      entry: pureWheelEntry(LOCAL_PACKAGE, fileName.split("-")[1], fileName),
      bytes: await readFile(path.join(pythonDir, "dist", fileName)),
    };
  };
  return Promise.all([...pyodidePackages, ...pypiPackages, loadLocalPackage()]);
}

/** Parses the vendor glass catalogs in Pyodide, using the unmodified packages. */
async function buildGlassCatalogs(packages, lock, cacheDir) {
  const packageDir = path.join(cacheDir, "catalog-packages");
  const lockPackages = {};
  for (const { entry, bytes } of packages) {
    const hash = sha256(bytes);
    const fileName = `${hash}/${entry.file_name}`;
    await cached(path.join(packageDir, fileName), async () => bytes);
    lockPackages[canonicalName(entry.name)] = {
      ...entry,
      file_name: fileName,
      sha256: hash,
    };
  }
  const { loadPyodide } = await import("pyodide");
  const runtime = await loadPyodide({
    env: { PYTHONHASHSEED: "0" },
    lockFileContents: { info: lock.info, packages: lockPackages },
    packageBaseUrl: `${packageDir}/`,
    packages: Object.keys(lockPackages),
    stdout: () => undefined,
  });
  const catalogs = runtime.runPython(`
from rayoptics_web_utils.env.glass_catalogs import build_prebuilt_glass_catalogs
build_prebuilt_glass_catalogs()
`);
  try {
    return catalogs.toJs();
  } finally {
    catalogs.destroy();
  }
}

async function createArchiveCompiler() {
  const { loadPyodide } = await import("pyodide");
  const runtime = await loadPyodide({ env: { PYTHONHASHSEED: "0" } });
  runtime.runPython(await readFile(COMPILER_PATH, "utf8"));
  const compileArchive = runtime.globals.get("compile_archive");
  return {
    runtime,
    compile(
      source,
      {
        installPrefix,
        omitDevelopmentFiles = false,
        omitExtensions = [],
        extraFiles = {},
      },
    ) {
      const toBytes = runtime.globals.get("bytes");
      const extra = runtime.toPy({});
      const extensions = runtime.toPy(omitExtensions);
      const proxies = [toBytes, extra, extensions];
      try {
        // Pyodide converts plain typed arrays only, not Node's Buffer subclass.
        const sourceBytes = toBytes(new Uint8Array(source));
        proxies.push(sourceBytes);
        for (const [name, content] of Object.entries(extraFiles)) {
          const contentBytes = toBytes(new Uint8Array(content));
          proxies.push(contentBytes);
          extra.set(name, contentBytes);
        }
        const result = compileArchive(
          sourceBytes,
          installPrefix,
          omitDevelopmentFiles,
          extensions,
          extra,
        );
        proxies.push(result);
        return result.toJs();
      } finally {
        proxies.forEach((proxy) => proxy.destroy());
      }
    },
  };
}

async function writeBundle({ outDir, lockInfo, stdlib, packages }) {
  await rm(outDir, { force: true, recursive: true });
  await mkdir(outDir, { recursive: true });

  const writeContentAddressed = async (fileName, bytes) => {
    const relativePath = `${contentDirectory(bytes)}/${fileName}`;
    await mkdir(path.join(outDir, path.dirname(relativePath)), {
      recursive: true,
    });
    await writeFile(path.join(outDir, relativePath), bytes);
    return relativePath;
  };

  const lockPackages = {};
  for (const { entry, bytes } of packages) {
    lockPackages[canonicalName(entry.name)] = {
      ...entry,
      file_name: await writeContentAddressed(entry.file_name, bytes),
      sha256: sha256(bytes),
    };
  }
  const manifest = JSON.stringify({
    stdlib: await writeContentAddressed("python_stdlib.zip", stdlib),
    lockfile: { info: lockInfo, packages: lockPackages },
  });
  const manifestName = `bundle-${contentDirectory(manifest)}.json`;
  await writeFile(path.join(outDir, manifestName), manifest);
  return manifestName;
}

async function buildPyodideBundle(projectRoot) {
  const cacheDir = path.join(projectRoot, "node_modules/.cache/pyodide-bundle");
  const pyodideDir = path.join(projectRoot, "node_modules/pyodide");
  const lock = JSON.parse(
    await readFile(path.join(pyodideDir, "pyodide-lock.json"), "utf8"),
  );
  const { version: pyodideVersion } = JSON.parse(
    await readFile(path.join(pyodideDir, "package.json"), "utf8"),
  );
  const pythonDirectory = `python${lock.info.python
    .split(".")
    .slice(0, 2)
    .join(".")}`;
  const packages = await collectPackages(
    projectRoot,
    lock,
    pyodideVersion,
    cacheDir,
  );

  const catalogsKey = sha256(
    pyodideVersion,
    await readFile(path.join(projectRoot, GLASS_CATALOGS_MODULE)),
    ...packages
      .filter(({ entry }) => entry.name !== LOCAL_PACKAGE)
      .map(({ bytes }) => sha256(bytes)),
  );
  const glassCatalogs = await cached(
    path.join(cacheDir, "glass-catalogs", catalogsKey),
    () => buildGlassCatalogs(packages, lock, cacheDir),
  );

  const compilerKey = sha256(pyodideVersion, await readFile(COMPILER_PATH));
  let compilerPromise;
  const compile = (bytes, options) => {
    const { extraFiles = {}, ...settings } = options;
    const key = sha256(
      compilerKey,
      JSON.stringify(settings),
      sha256(bytes),
      ...Object.entries(extraFiles).flatMap(([name, content]) => [
        name,
        sha256(content),
      ]),
    );
    return cached(path.join(cacheDir, "compiled", key), async () => {
      compilerPromise ??= createArchiveCompiler();
      return (await compilerPromise).compile(bytes, options);
    });
  };

  const bundled = [];
  for (const { entry, bytes, buildOnly, omitExtensions } of packages) {
    if (buildOnly) continue;
    const extraFiles =
      entry.name === PREBUILT_CATALOGS_PACKAGE
        ? { "opticalglass/data/rayoptics_web_catalogs.pickle": glassCatalogs }
        : {};
    bundled.push({
      entry,
      bytes: await compile(bytes, {
        installPrefix: `/lib/${pythonDirectory}/site-packages`,
        omitDevelopmentFiles: true,
        omitExtensions,
        extraFiles,
      }),
    });
  }
  const stdlib = await compile(
    await readFile(path.join(pyodideDir, "python_stdlib.zip")),
    { installPrefix: `/lib/${pythonDirectory.replace(".", "")}.zip` },
  );

  return writeBundle({
    outDir: path.join(projectRoot, "public/pyodide-bundle"),
    lockInfo: lock.info,
    stdlib,
    packages: bundled,
  });
}

if (require.main === module) {
  buildPyodideBundle(process.cwd())
    .then((manifestName) => console.log(`Built Pyodide bundle ${manifestName}`))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}

module.exports = {
  buildPyodideBundle,
  createArchiveCompiler,
  localWheelName,
  resolvePyodidePackages,
  writeBundle,
};
