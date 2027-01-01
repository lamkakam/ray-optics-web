const { cp, rm } = require("node:fs/promises");
const path = require("node:path");

const TEST_FILE_PATTERN = /\.(?:test|spec)\./i;
const SPECIFICATION_SIDECAR_PATTERN =
  /\.(?:[cm]?js|tsx?|json|sh|py)\.md$/i;

function shouldCopy(relativePath) {
  const segments = relativePath.split(path.sep);
  const basename = segments.at(-1) ?? "";

  if (segments.includes("__tests__") || TEST_FILE_PATTERN.test(basename)) {
    return false;
  }
  if (SPECIFICATION_SIDECAR_PATTERN.test(basename)) {
    return false;
  }
  if (basename.endsWith(".whl")) {
    return segments[0] === "pyodide-bundle";
  }
  return true;
}

async function prepareRelease(outDir, destinationDir) {
  await rm(destinationDir, { force: true, recursive: true });
  await cp(outDir, destinationDir, {
    recursive: true,
    filter: (sourcePath) =>
      shouldCopy(path.relative(outDir, sourcePath)),
  });
}

if (require.main === module) {
  prepareRelease(path.resolve("out"), path.resolve("release-dist")).catch(
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  );
}

module.exports = { prepareRelease, shouldCopy };
