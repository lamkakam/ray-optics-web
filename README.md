# ray-optics-web

A web-based GUI for [RayOptics v0.9.10](https://github.com/mjhoptics/ray-optics) that runs entirely in the browser — no backend server required (except for serving the static assets). Python computations execute client-side via [Pyodide](https://pyodide.org/) (WebAssembly). Pyodide is served from [jsDelivr](https://www.jsdelivr.com/); RayOptics and its dependencies are served from [Python Hosted](https://pythonhosted.org/).

**Live demo with full functionalities:** [https://ray-optics-web.vestibulum.xyz](https://ray-optics-web.vestibulum.xyz)

**Live demo on GitHub Page:** [https://lamkakam.github.io/ray-optics-web/](https://lamkakam.github.io/ray-optics-web/)

> **Note:** This webapp requires to have HTTP COOP header set with `same-origin` and COEP header with `require-corp` for the functionality of aborting long optical system optimization.

## Disclaimer

This tool is provided for **educational and exploratory purposes only**. **NO GUARANTEE OF ACCURACY - USE AT YOUR OWN RISK.** It is not intended for production or professional optical design use.

## Non-Affiliation Notice

This project is not affiliated with, endorsed by, or in any way officially connected with any organization, institution, or individual mentioned in this project.

## Features

- **Example systems** — including Schmidt Camera, reflectors, achromats, apochromats, an eyepiece, etc.
- **System specs editor** — aperture, fields, wavelengths (Fraunhofer lines or custom)
- **Prescription editor** — per-surface radius of curvature, thickness, glass/reflective surface/air/fluorite, aperture stop
  - Aspherical surfaces: conic constant and polynomial coefficients for even aspheric surfaces
  - Decenter/tilt
  - Reflective surfaces (mirrors)
  - Semi-diameter of each surface: can be set automatically or manually
- **Lens layout** — PNG diagram of the optical system
- **Analysis plots** — ray fan, OPD fan, spot diagram, field curvature, astigmatism, longitudinal spherical aberration, surface-by-surface 3rd-order Seidel aberration breakdown, Strehl vs wavelength, chromatic focal shift, wavefront map, geometric PSF, diffraction PSF, diffraction MTF
- **3rd-order Seidel aberrations** — surface-by-surface breakdown, transverse ray aberrations, wavefront aberrations (in waves of reference wavelength set in System Specs), field curvature
- **Zernike wavefront analysis** — Strehl ratio, Zernike polynomial terms (Fringe and Noll ordering up to quaternary spherical)
- **Focusing** — optimize image surface position by minimizing monochromatic/polychromatic spot size/wavefront error
- **Optimization** — dedicated optimization workspace for lens designs (currently only SciPy `least_squares` with `trf` or `lm`, and `differential_evolution`), with operands for RMS spot size, OPD difference, paraxial focal length, paraxial f-number, and third-order (Seidel) wavefront aberrations for the whole system or one surface, and optimizable variables for surface radius, thickness, conic constant and coefficients for aspheric profile
- **First-order properties** — EFL, BFD, image height, f/#, NA at object and image space
- **Import / export** JSON configuration files for this web app

## Usage

### Loading an example

1. Open the app in a browser and wait for the initialization to complete
2. Select an example from the dropdown (e.g. "Sasian Triplet")
3. Confirm the overwrite dialog → click **Update System**
4. The lens layout diagram and first-order properties appear

### Entering a prescription manually
1. In the **System Specs** tab, configure aperture, fields, and wavelengths
2. Click the **Prescription** tab, add or remove surfaces as needed
3. Double-click a cell to edit radius or thickness; click a cell to select a medium from the glass catalog
4. Configure aspherical surfaces, decenter/tilt as needed
5. Click **Update System**

### Importing / Exporting a config

- **Load Config**: click the import button in the Prescription tab and select a JSON file previously exported from this web app
- **Download Config**: download the current design as a JSON file

## Development Setup

```bash
# Install dependencies
npm ci

# Initialize the venv for the internal Python package and install deps for the development
bash scripts/init-python-venv.sh

# Activate the venv of the internal Python package
source scripts/activate-venv.sh

# Build the browser bundle of Python packages and then run dev server (http://localhost:3000)
npm run dev

# Type check
npm run type-check

# Lint
npm run lint

# Unit tests (Jest)
npm run test

# Unit tests for the internal Python package
bash scripts/run-python-tests.sh

# Type check the internal Python package with Pyright
# (requires the initialized Python venv above)
npm run type-check:python

# E2E tests (Playwright)
npm run test:e2e

# Refresh the tracked npm and Python third-party dependency license reports
# (requires the initialized Python venv above)
npm run generate:third-party-licenses

# Refresh only the tracked Python third-party dependency license report
# (requires the initialized Python venv above)
npm run generate:python-third-party-licenses

# Build the browser bundle of Python packages and then build the Next app
npm run build

# Serve the built app locally
npm run serve
```

Production releases and both static hosting targets are driven by version
tags. See [Releases and deployments](./DEPLOYMENT.md) for the tag format,
separate build paths, Cloudflare requirements, and local verification steps.

The tracked root-level reports are refreshed explicitly with `npm run generate:third-party-licenses`; this requires `src/python/.venv` to have been initialized first and refreshes both `THIRD-PARTY-LICENSES.md` and `THIRD-PARTY-PYTHON-LICENSES.md`. To refresh only the tracked Python report, run `npm run generate:python-third-party-licenses` after initializing the venv; it updates only `THIRD-PARTY-PYTHON-LICENSES.md`. The production build also generates deployment copies at `out/THIRD-PARTY-LICENSES.md` and `out/THIRD-PARTY-PYTHON-LICENSES.md` through `postbuild`.

### Local mutation testing

Stryker 10.2.0 runs application TypeScript and TSX mutations through the existing Jest 30 suite. The Stryker packages require Node 22 or newer, and the suite's jsdom 31 requires Node 22.22.2+ (22.x), 24.15+ (24.x), or 26+. Mutation testing is on demand, with no CI workflow or mutation-score gate.

```bash
# Full application mutation campaign (potentially lengthy)
npm run test:mutation

# Instrument the full scope and check the initial Jest run without testing mutants
npm run test:mutation -- --dryRunOnly

# Focus on a utility or a small TSX component
npm run test:mutation -- --mutate src/shared/lib/chart-formatting/formatPlotValue.ts
npm run test:mutation -- --mutate src/shared/components/primitives/Button/Button.tsx

# Limit workers when memory or CPU is constrained
npm run test:mutation -- --mutate src/shared/lib/chart-formatting/formatPlotValue.ts --concurrency 2
```

The npm lifecycle hook generates the TypeScript Python-export helpers before sandbox creation. Jest still needs the Python source files and `src/python/pyproject.toml` as text inputs; mutation testing does not execute Python. It also needs the six existing Photons to Photos `.txt` fixtures in the Git-ignored `src/__tests__/data/photons-to-photos/` directory, as required by the parser and lens-editor tests. Supply those fixtures locally before a full run; `npm ci` does not create them.

Stryker copies those fixtures, generated helpers, tests, mocks, and Python sources into its sandbox even though some are Git-ignored. Mutation targets exclude tests/specs, test and mock directories, fixtures, E2E tests, Python, and generated code. Sandbox copying excludes local agent metadata, build artifacts, Python environments, caches, and reports. Temporary `.stryker-tmp/` directories are Git-ignored and excluded from ordinary Jest discovery and TypeScript checking.

Runs use per-test coverage and related-test selection with Stryker's default worker concurrency; CLI flags can override concurrency. Expect focused runs to take seconds to minutes and the full campaign to take substantially longer than Jest because it tests many mutations. Start with the full-scope dry run and focused runs when checking setup. Incremental mode and the optional TypeScript mutant checker are disabled initially.

Console output summarizes progress and scores. Open `reports/mutation/mutation.html` for the interactive report or inspect `reports/mutation/mutation.json` programmatically. Each mutation run overwrites these Git-ignored reports, so copy them elsewhere to retain a result. A dry run checks instrumentation and test compatibility without measuring a mutation score or writing reports. See the [Stryker Jest runner documentation](https://stryker-mutator.io/docs/stryker-js/jest-runner/) for integration details.

Mutmut 3.7.0 runs mutation tests for the complete internal `rayoptics_web_utils` Python package through its existing pytest suite. Run these commands from `src/python/` after initializing the venv. Project-provided Mutmut runs use `--max-children 2` to cap concurrent workers, because Mutmut otherwise defaults to the host CPU count. Python mutation testing is local-only and has no CI workflow or mutation-score gate.

```bash
cd src/python

# Full Python package mutation campaign (potentially lengthy)
.venv/bin/mutmut run --max-children 2

# Focus on the annular aperture implementation
.venv/bin/mutmut run --max-children 2 "rayoptics_web_utils.aperture.annular*"

# Summarize mutation results
.venv/bin/mutmut results

# Interactively browse individual mutants
.venv/bin/mutmut browse
```

Mutmut stores its generated cache and working tree in the Git-ignored `src/python/mutants/` directory. Surviving mutants are informational for local review. See the [Mutmut configuration documentation](https://redirect.github.com/boxed/mutmut#configuration) for the supported configuration contract.

## Third-Party Licenses (Including Transitive Deps)

See the [list of third-party TypeScript and JavaScript package licenses](./THIRD-PARTY-LICENSES.md) and the [list of third-party Python package licenses](./THIRD-PARTY-PYTHON-LICENSES.md).

### Source Code of AGPL Packages

The deployed site and the release archives contain the following package under the GNU Affero General Public License v3 as compiled Python bytecode. Its complete source code for exactly the shipped version is available here:

| Package | Version | License | Source code |
| --- | --- | --- | --- |
| zmxtools | 0.1.5 | AGPL-3.0 | [zmxtools-0.1.5.tar.gz](https://files.pythonhosted.org/packages/9e/75/71ac464a533af4f378e24739690b561879626bd8b1a472f24dc28be945ca/zmxtools-0.1.5.tar.gz) ([PyPI release page](https://pypi.org/project/zmxtools/0.1.5/)) |

The package is not modified, only compiled by [the bundle build](./scripts/build-pyodide-bundle.js.md).

## Architecture

RayOptics computations are CPU-intensive. The app runs the Python runtime ([Pyodide v314.0.0](https://pyodide.org/)) inside a **module Web Worker** so the main thread (and the UI) stays responsive. The loader is bundled from the npm package, while the WebAssembly runtime is served from the matching versioned jsDelivr path. Python packages and the standard library are precompiled at build time and served with the app, which avoids compiling them on every page load (see [the bundle build](./scripts/build-pyodide-bundle.js.md)). Communication between the React frontend and the worker uses [Comlink](https://github.com/GoogleChromeLabs/comlink) for typed async RPC — raw `postMessage` is never used directly.

```
Browser
├── Main thread (Next.js / React)
│   └── Comlink proxy → Web Worker
└── Web Worker
    └── Pyodide → rayoptics (Python)
```

## Third-Party Data

### Fluorite (CaF2) refractive index data

The refractive index data for fluorite used in this app is sourced from [refractiveindex.info](https://refractiveindex.info/?shelf=main&book=CaF2&page=Malitson) and is at `python/src/rayoptics_web_utils/data/CaF2_Malitson.yml`.

- Source file: https://refractiveindex.info/database/data/main/CaF2/nk/Malitson.yml

**Citations:**

- I. H. Malitson. A redetermination of some optical properties of calcium fluoride. [*Appl. Opt.* **2**, 1103–1107 (1963)](https://opg.optica.org/ao/abstract.cfm?uri=ao-2-11-1103).
- M. N. Polyanskiy. Refractiveindex.info database of optical constants. *Sci. Data* **11**, 94 (2024). https://doi.org/10.1038/s41597-023-02898-2

### Fused Silica (SiO2) refractive index data
The refractive index data for fused silica used in this app is sourced from [refractiveindex.info](https://refractiveindex.info/?shelf=main&book=SiO2&page=Malitson) and is at `src/python/src/rayoptics_web_utils/data/FusedSilica_Malitson.yml`.

- Source file: https://refractiveindex.info/database/data/main/SiO2/nk/Malitson.yml

**Citations:**
- Sellmeier formula is reported in Ref. 1 for the 0.21–3.71 μm wavelength range. Ref. 2 verifies the validity of the formula up to 6.7 μm:

1. I. H. Malitson. Interspecimen comparison of the refractive index of fused silica. [*J. Opt. Soc. Am.* **55**, 1205-1208 (1965)](https://opg.optica.org/josa/abstract.cfm?uri=josa-55-10-1205)
2. C. Z. Tan. Determination of refractive index of silica glass for infrared wavelengths by IR spectroscopy. [*J. Non-Cryst. Solids* **223**, 158-163 (1998)](https://www.sciencedirect.com/science/article/abs/pii/S0022309397004389?via%3Dihub)
- M. N. Polyanskiy. Refractiveindex.info database of optical constants. *Sci. Data* **11**, 94 (2024). https://doi.org/10.1038/s41597-023-02898-2

### Water (H2O) refractive index data
The refractive index data for water used in this app is sourced from [refractiveindex.info](https://refractiveindex.info/?shelf=main&book=H2O&page=Daimon-20.0C) and is at `src/python/src/rayoptics_web_utils/data/Water_Daimon-20.0C.yml`.

- Source file: https://refractiveindex.info/database/data/main/H2O/nk/Daimon-20.0C.yml

**Citations:**
- M. Daimon and A. Masumura. Measurement of the refractive index of distilled water from the near-infrared region to the ultraviolet region. [*Appl. Opt.* **46**, 3811-3820 (2007)](https://opg.optica.org/ao/abstract.cfm?uri=ao-46-18-3811)
- M. N. Polyanskiy. Refractiveindex.info database of optical constants. *Sci. Data* **11**, 94 (2024). https://doi.org/10.1038/s41597-023-02898-2

### Schott D 263® T eco refractive index data
The refractive index data for Schott D 263® T eco used in this app is sourced from [refractiveindex.info](https://refractiveindex.info/?shelf=specs&book=SCHOTT-misc&page=D263TECO) and is at `src/python/src/rayoptics_web_utils/data/D263TECO.yml`.

- Source file: https://refractiveindex.info/database/data/specs/schott/misc/D263TECO.yml

**Citations:**
- Schott AG. [Technical Details of D 263®](https://www.schott.com/en-gb/products/d-263-p1000318/technical-details?tab=498c0589188c466196b726e78d1c8d4a).
- M. N. Polyanskiy. Refractiveindex.info database of optical constants. *Sci. Data* **11**, 94 (2024). https://doi.org/10.1038/s41597-023-02898-2

### License for Third-Party Refractive Index Data ###

[CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/) — these aforementioned third-party refractive index data files are **not** subject to the license of this repository.

### Example Optical Systems

The bundled example optical systems are derived or adapted from the following sources:

- **Sasian Triplet** — from the [RayOptics example gallery](https://ray-optics.readthedocs.io/en/latest/examples/SasianTriplet/SasianTriplet.html), which cites Prof. José Sasián's OPTI 517 course at the University of Arizona (https://wp.optics.arizona.edu/jsasian/courses/opti-517/).
- **Newtonian Reflector with Optical Window** — [telescope-optics.net: Reflecting telescopes](https://www.telescope-optics.net/reflecting.htm)
- **Herschel's 40-foot Reflector** — [telescope-optics.net: Early telescopes](https://www.telescope-optics.net/early%20telescopes.htm)
- **Mike I. Jones's Improved Herschel Reflector** — [telescope-optics.net: Early telescopes](https://www.telescope-optics.net/early%20telescopes.htm)
- **Tilted Houghton-Herschel 150mm f/8** — [telescope-optics.net: Miscellaneous optics](https://www.telescope-optics.net/miscellaneous_optics.htm)
- **Terry Platt's 318mm f/21 Buchroeder "Quad-Schiefspiegler"** — [telescope-optics.net: ATM telescopes](https://www.telescope-optics.net/ATM_telescopes.htm)
- **Clyde Bone Jr. 30-inch f/5 Mersenne** — [telescope-optics.net: ATM telescopes](https://www.telescope-optics.net/ATM_telescopes.htm)
- **Schmidt Camera 200mm f/5** — [telescope-optics.net: Schmidt camera aberrations](https://telescope-optics.net/schmidt_camera_aberrations.htm)
- **Ortho-APO 130mm f/7.7** (Example #57) — [telescope-optics.net: Commercial telescopes](https://www.telescope-optics.net/commercial_telescopes.htm)
- **Fluorite Doublet APO 130mm f/8** (Example #27) — [telescope-optics.net: Commercial telescopes](https://www.telescope-optics.net/commercial_telescopes.htm)
- **Fraunhofer Achromat 120mm f/23.6** and **f/7.5** — derived from [telescope-optics.net: Achromats](https://telescope-optics.net/achromats.htm)
- **APO Doublet (S-FPL53/N-ZK7) 120mm f/7.5** (Example #19) — [telescope-optics.net: Commercial telescopes](https://www.telescope-optics.net/commercial_telescopes.htm)
- **APO Petzval 140mm f/7** (Design 11.24, and variant with rear lenses removed) — [telescope-optics.net: Miscellaneous optics](https://www.telescope-optics.net/miscellaneous_optics.htm)
- **Reverse Raytraced Imaizumi M. Eyepiece (modified)** — eyepiece design by Imaizumi M., U.S. Patent 5,557,464 (1996); modified configuration from [telescope-optics.net: Eyepiece raytrace](https://www.telescope-optics.net/eyepiece_raytrace.htm)
- **Fisheye Lens Example** - from a [GitHub discussion](https://redirect.github.com/mjhoptics/ray-optics/discussions/157#discussioncomment-11589178)
- **Cell Phone Camera Lens** - from the [RayOptics example gallery](https://ray-optics.readthedocs.io/en/stable/examples/Cell_Phone_lens/Cell_Phone_lens.html), which cites U.S. Patent 7,535,658
- **Diffraction Grating (Transmissive) Example** - from a [GitHub discussion](https://redirect.github.com/mjhoptics/ray-optics/discussions/156#discussioncomment-10790331)
- **Diffraction Grating (Reflective) Example** - from a [GitHub discussion](https://redirect.github.com/mjhoptics/ray-optics/discussions/147#discussioncomment-9360602)
- **Superachromatic High NA Immersion Microscope Objective with Tube Lens US#9,645,380 Example 1 (2013)** - from [High aperture immersion objective (US9645380B2)](https://patents.google.com/patent/US9645380B2/)
- **Reversed Tracing of Superachromatic Air Microscope Objective US#7,158,310 Example 3 (2005)** - from [Lens Design: Microscopes and objectives](https://www.lens-designs.com/microscopes)
- **Polychromatic Quadruplet Refractor DE 10 2016 123 732 A1 Example 6 (2017)** - from [Polychromatisches Objektiv und Verfahren zum Entwurf eines polychromatischen Objektivs (DE102016123732A1)](https://patents.google.com/patent/DE102016123732A1)

## License

See [LICENSE](./LICENSE).
