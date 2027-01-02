import { fetchPyodideBundle } from "@/workers/fetchPyodideBundle";

const manifestName = "bundle-0123456789abcdef.json";
const manifest = {
  stdlib: "hash/python_stdlib.zip",
  lockfile: { info: {}, packages: {} },
};

describe("fetchPyodideBundle", () => {
  const originalFetch = global.fetch;
  const originalEnv = { ...process.env };
  const fetchMock = jest.fn();

  beforeEach(() => {
    global.fetch = fetchMock;
    fetchMock.mockReset().mockResolvedValue({
      ok: true,
      json: async () => manifest,
    });
    delete process.env.NEXT_PUBLIC_BASE_PATH;
    process.env.NEXT_PUBLIC_PYODIDE_BUNDLE = manifestName;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    process.env = { ...originalEnv };
  });

  it.each([
    ["", "/pyodide-bundle/"],
    ["/ray-optics-web", "/ray-optics-web/pyodide-bundle/"],
  ])("loads the manifest below base path %j", async (basePath, directory) => {
    process.env.NEXT_PUBLIC_BASE_PATH = basePath;
    const baseUrl = `${self.location.origin}${directory}`;

    await expect(fetchPyodideBundle()).resolves.toEqual({
      ...manifest,
      baseUrl,
    });
    expect(fetchMock).toHaveBeenCalledWith(`${baseUrl}${manifestName}`);
  });

  it("rejects when the manifest is unavailable", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404 });
    await expect(fetchPyodideBundle()).rejects.toThrow("404");
  });

  it("explains how to build a missing bundle", async () => {
    delete process.env.NEXT_PUBLIC_PYODIDE_BUNDLE;
    await expect(fetchPyodideBundle()).rejects.toThrow(
      "npm run build:pyodide-bundle",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
