import packageJson from "../package.json";
import packageLockJson from "../package-lock.json";

describe("version metadata", () => {
  const semverPattern = /^\d+\.\d+\.\d+$/;

  it("keeps app package metadata in sync", () => {
    expect(packageJson.version).toMatch(semverPattern);
    expect(packageLockJson.version).toBe(packageJson.version);
    expect(packageLockJson.packages[""].version).toBe(packageJson.version);
  });
});
