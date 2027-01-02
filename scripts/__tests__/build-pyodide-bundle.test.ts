import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdtemp,
  readdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import bundleConfig from "../pyodide-bundle.config.json";
import {
  localWheelName,
  resolvePyodidePackages,
  writeBundle,
} from "../build-pyodide-bundle";

function lockPackage(name: string, depends: string[] = []) {
  return {
    name,
    version: "fixture",
    file_name: `${name}.whl`,
    install_dir: "site",
    sha256: "upstream",
    package_type: "package",
    imports: [name],
    depends,
    unvendored_tests: false,
  };
}

describe("resolvePyodidePackages", () => {
  const packages = {
    "python-dateutil": lockPackage("python-dateutil", ["six"]),
    six: lockPackage("six"),
    pandas: lockPackage("pandas", ["python_dateutil"]),
    unused: lockPackage("unused"),
  };

  it("returns each transitive dependency once in sorted order", () => {
    expect(resolvePyodidePackages(packages, ["six", "pandas"])).toEqual([
      "pandas",
      "python-dateutil",
      "six",
    ]);
  });

  it("rejects a package that Pyodide does not distribute", () => {
    expect(() => resolvePyodidePackages(packages, ["missing"])).toThrow(
      "missing",
    );
  });
});

describe("writeBundle", () => {
  const sha256 = (value: string) =>
    createHash("sha256").update(value).digest("hex");

  async function writeFixture(outDir: string, wheel: string) {
    return writeBundle({
      outDir,
      lockInfo: { arch: "wasm32" },
      stdlib: Buffer.from("stdlib"),
      packages: [{ entry: lockPackage("demo"), bytes: Buffer.from(wheel) }],
    });
  }

  it("content-addresses every file and records integrity in the manifest", async () => {
    const outDir = await mkdtemp(path.join(tmpdir(), "pyodide-bundle-"));

    const manifestName = await writeFixture(outDir, "wheel");

    const manifestText = await readFile(
      path.join(outDir, manifestName),
      "utf8",
    );
    const manifest = JSON.parse(manifestText);
    expect(manifestName).toBe(
      `bundle-${sha256(manifestText).slice(0, 16)}.json`,
    );
    expect(manifest.stdlib).toBe(
      `${sha256("stdlib").slice(0, 16)}/python_stdlib.zip`,
    );
    expect(manifest.lockfile.info).toEqual({ arch: "wasm32" });
    expect(manifest.lockfile.packages.demo).toMatchObject({
      file_name: `${sha256("wheel").slice(0, 16)}/demo.whl`,
      sha256: sha256("wheel"),
    });
    await expect(
      readFile(
        path.join(outDir, manifest.lockfile.packages.demo.file_name),
        "utf8",
      ),
    ).resolves.toBe("wheel");
  });

  it("removes files from the previous build and renames only changed content", async () => {
    const outDir = await mkdtemp(path.join(tmpdir(), "pyodide-bundle-"));
    const first = await writeFixture(outDir, "old");
    const firstEntries = await readdir(outDir);

    const second = await writeFixture(outDir, "new");
    const secondEntries = await readdir(outDir);

    expect(second).not.toBe(first);
    expect(secondEntries).toHaveLength(firstEntries.length);
    expect(secondEntries).toContain(sha256("stdlib").slice(0, 16));
    expect(secondEntries).not.toContain(sha256("old").slice(0, 16));
    expect(secondEntries).not.toContain(first);
  });
});

describe("writeBundle lock keys", () => {
  it("normalizes package names the way Pyodide looks them up", async () => {
    const outDir = await mkdtemp(path.join(tmpdir(), "pyodide-bundle-"));
    const manifestName = await writeBundle({
      outDir,
      lockInfo: {},
      stdlib: Buffer.from("stdlib"),
      packages: [
        { entry: lockPackage("Mixed_Case"), bytes: Buffer.from("wheel") },
      ],
    });
    const manifest = JSON.parse(
      await readFile(path.join(outDir, manifestName), "utf8"),
    );

    expect(Object.keys(manifest.lockfile.packages)).toEqual(["mixed-case"]);
  });
});

describe("localWheelName", () => {
  async function writePyproject(contents: string): Promise<string> {
    const directory = await mkdtemp(path.join(tmpdir(), "pyproject-"));
    const pyprojectPath = path.join(directory, "pyproject.toml");
    await writeFile(pyprojectPath, contents);
    return pyprojectPath;
  }

  it("derives the wheel filename from the project version", async () => {
    const pyprojectPath = await writePyproject(
      '[project]\nversion = "fixture-version"\nrequires-python = ">=3"\n',
    );
    await expect(localWheelName(pyprojectPath)).resolves.toBe(
      "rayoptics_web_utils-fixture-version-py3-none-any.whl",
    );
  });

  it("rejects a project without a version", async () => {
    const pyprojectPath = await writePyproject("[project]\n");
    await expect(localWheelName(pyprojectPath)).rejects.toThrow(
      `Unable to read project version from ${pyprojectPath}`,
    );
  });
});

/** Runs the production compiler in a separate Node process, avoiding Jest's Pyodide mock. */
describe("compiled archives", () => {
  interface CompiledArchive {
    readonly names: string[];
    readonly imported: string;
    readonly sourceCopied: boolean;
    readonly recordMatches: boolean;
    readonly deterministic: boolean;
  }

  let compiled: CompiledArchive;

  beforeAll(() => {
    const output = execFileSync(
      process.execPath,
      [
        "-e",
        `
const { createArchiveCompiler } = require('./scripts/build-pyodide-bundle.js');
(async () => {
  const compiler = await createArchiveCompiler();
  const source = (stamp) => compiler.runtime.runPython(\`
import io, zipfile
buffer = io.BytesIO()
with zipfile.ZipFile(buffer, 'w') as archive:
    for name, text in {
        'demo/__init__.py': 'VALUE = {"b", "a", "c"} and frozenset(("x", "y", "z"))\\\\nNAME = "compiled"\\\\n',
        # CPython merges these equal sets only when their strings are not interned yet.
        'demo/sets.py': """
def first(name):
    if name.casefold() in {'air', 'refl'}:
        raise ValueError(f'x {name}')
def second(names):
    for entry in names:
        if callable(entry):
            left, right = entry()
        elif names.casefold() in {'air', 'refl'}:
            raise ValueError(f'y {names}')
""",
        'demo/broken.py': 'print "python 2"\\\\n',
        'demo/data.txt': 'data',
        'demo/sheet.xlsx': 'sheet',
        'demo/stub.pyi': 'stub',
        'demo/tests/test_demo.py': 'raise AssertionError',
        'demo-1.dist-info/licenses/tests/LICENSE': 'license',
        'demo-1.dist-info/RECORD': 'stale',
    }.items():
        archive.writestr(zipfile.ZipInfo(name, (\${stamp}, 1, 1, 0, 0, 0)), text)
buffer.getvalue()
\`).toJs();
  const options = {
    installPrefix: '/lib/site-packages',
    omitDevelopmentFiles: true,
    omitExtensions: ['.xlsx'],
    extraFiles: { 'demo/extra.bin': Buffer.from([1, 2, 3]) },
  };
  const first = compiler.compile(Buffer.from(source(2001)), options);
  compiler.runtime.runPython('import sys; kept = [sys.intern(name) for name in ("air", "refl")]');
  const second = compiler.compile(source(2002), options);
  compiler.runtime.FS.writeFile('/tmp/demo.zip', first);
  const inspected = JSON.parse(compiler.runtime.runPython(\`
import base64, csv, hashlib, json, sys, zipfile
archive = zipfile.ZipFile('/tmp/demo.zip')
archive.extractall('/tmp/demo')
sys.path.insert(0, '/tmp/demo')
import demo
rows = [row for row in csv.reader(archive.read('demo-1.dist-info/RECORD').decode().splitlines())]
digest = lambda name: 'sha256=' + base64.urlsafe_b64encode(hashlib.sha256(archive.read(name)).digest()).rstrip(b'=').decode()
json.dumps({
    'names': sorted(archive.namelist()),
    'imported': demo.NAME,
    'sourceCopied': demo.__file__.endswith('.py'),
    'recordMatches': sorted(row[0] for row in rows) == sorted(archive.namelist())
        and all(row[1] == digest(row[0]) for row in rows if row[1]),
})
\`));
  console.log(JSON.stringify({ ...inspected, deterministic: Buffer.compare(Buffer.from(first), Buffer.from(second)) === 0 }));
})().catch((error) => { console.error(error); process.exit(1); });
`,
      ],
      { cwd: process.cwd(), encoding: "utf8", timeout: 30_000 },
    );
    compiled = JSON.parse(output.trim().split("\n").at(-1) as string);
  }, 35_000);

  it("replaces sources with importable bytecode", () => {
    expect(compiled.imported).toBe("compiled");
    expect(compiled.sourceCopied).toBe(false);
  });

  it("omits development files and configured data but keeps licenses and uncompilable sources", () => {
    expect(compiled.names).toEqual([
      "demo-1.dist-info/RECORD",
      "demo-1.dist-info/licenses/tests/LICENSE",
      "demo/__init__.pyc",
      "demo/broken.py",
      "demo/data.txt",
      "demo/extra.bin",
      "demo/sets.pyc",
    ]);
  });

  it("regenerates the installation record", () => {
    expect(compiled.recordMatches).toBe(true);
  });

  it("produces identical bytes regardless of source timestamps and earlier interpreter activity", () => {
    expect(compiled.deterministic).toBe(true);
  });
});

/** The browser bundle and the local test environment must run the same package versions. */
describe("bundle package pins", () => {
  it("match the versions installed in the local Python environment", async () => {
    const pythonDir = path.join(process.cwd(), "src/python");
    const pins = new Map(
      (
        await Promise.all(
          ["pyproject.toml", "requirements-nodeps.txt"].map((file) =>
            readFile(path.join(pythonDir, file), "utf8"),
          ),
        )
      )
        .join("\n")
        .match(/^[\s"]*[A-Za-z0-9_-]+==[0-9.]+/gm)
        ?.map((pin) => pin.replace(/[\s"]/g, "").split("==") as [string, string]),
    );

    const mismatched = bundleConfig.pypiWheels.filter(
      ({ name, version }) => pins.has(name) && pins.get(name) !== version,
    );
    const unpinned = ["rayoptics", "opticalglass", "zemaxglass", "zmxtools"]
      .filter((name) => !pins.has(name));

    expect(mismatched).toEqual([]);
    expect(unpinned).toEqual([]);
  });
});

/** The AGPL requires a clear link to the exact source of every package shipped as bytecode. */
describe("AGPL package sources", () => {
  const agplPackages = bundleConfig.pypiWheels.filter(({ license }) =>
    license?.startsWith("AGPL"),
  );

  it("declares the source archive of the shipped version", () => {
    expect(agplPackages.map(({ name }) => name)).toEqual(["zmxtools"]);
    for (const { name, version, sourceUrl } of agplPackages) {
      expect(sourceUrl).toMatch(/^https:\/\/files\.pythonhosted\.org\//);
      expect(path.posix.basename(sourceUrl ?? "")).toBe(
        `${name}-${version}.tar.gz`,
      );
    }
  });

  it.each(agplPackages)("links to the source of $name in the README", async ({
    name,
    version,
    sourceUrl,
  }) => {
    const readme = await readFile(
      path.join(process.cwd(), "README.md"),
      "utf8",
    );
    expect(readme).toContain(`[${name}-${version}.tar.gz](${sourceUrl})`);
  });
});
