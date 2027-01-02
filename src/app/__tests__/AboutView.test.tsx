import { render, screen } from "@testing-library/react";
import AboutPage from "@/app/about/page";
import packageJson from "../../../package.json";
import bundleConfig from "../../../scripts/pyodide-bundle.config.json";

// Model JSON modules with only a default export, as required by the bundler.
jest.mock("../../../package.json", () => ({
  __esModule: true,
  default: jest.requireActual("../../../package.json"),
}));

/** Covers About content and the version from a default-exporting package JSON module. */
describe("AboutPage", () => {
  it("renders heading 'About'", () => {
    render(<AboutPage />);
    expect(screen.getByRole("heading", { name: "About" })).toBeInTheDocument();
  });

  it("displays the package version", () => {
    render(<AboutPage />);
    expect(
      screen.getByText(`Version: ${packageJson.version}`),
    ).toBeInTheDocument();
  });

  it("contains 'Ray Optics Web' text", () => {
    render(<AboutPage />);
    expect(screen.getAllByText(/Ray Optics Web/i).length).toBeGreaterThan(0);
  });

  it("links to the exact source of every bundled AGPL package", () => {
    render(<AboutPage />);
    const agplPackages = bundleConfig.pypiWheels.filter(({ license }) =>
      license?.startsWith("AGPL"),
    );

    expect(agplPackages).not.toHaveLength(0);
    for (const { name, version, sourceUrl } of agplPackages) {
      expect(
        screen.getByRole("link", {
          name: `Download the source code of ${name} ${version}`,
        }),
      ).toHaveAttribute("href", sourceUrl);
    }
  });
});
