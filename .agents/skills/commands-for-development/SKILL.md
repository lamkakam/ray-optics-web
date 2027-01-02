---
name: commands-for-development
description: Bash commands for development, testing, building, and serving ray-optics-web
---

## Commands for Development

### Install dependencies:

```bash
npm ci
```

### Initialize the venv for the local Python package and install deps for the development:

```bash
bash <project-root>/scripts/init-python-venv.sh
```

### Build the browser bundle of Python packages and then run dev server (http://localhost:3000):

```bash
npm run dev
```

### Type check:

```bash
npm run type-check
```

### Type check the internal Python package (Pyright; requires the initialized venv):

```bash
npm run type-check:python
```

### Lint:

```bash
npm run lint
```

### Format

```bash
npm run format
```

### Unit tests (Jest):

```bash
npm run test
```

### Local mutation tests (Stryker through Jest):

```bash
# Full application campaign; can take substantially longer than Jest
npm run test:mutation

# Full-scope instrumentation and initial test run only
npm run test:mutation -- --dryRunOnly

# Bounded utility and TSX runs
npm run test:mutation -- --mutate src/shared/lib/chart-formatting/formatPlotValue.ts
npm run test:mutation -- --mutate src/shared/components/primitives/Button/Button.tsx

# Optional worker limit; otherwise Stryker uses its default concurrency
npm run test:mutation -- --mutate src/shared/lib/chart-formatting/formatPlotValue.ts --concurrency 2
```

Use the full-scope dry run plus focused runs to validate setup; an exhaustive mutation campaign is not needed for configuration changes. Focused runs generally take seconds to minutes. No CI workflow or mutation-score gate is configured, and incremental mode and the optional TypeScript mutant checker are disabled.

The `pretest:mutation` lifecycle hook generates Python-export TypeScript helpers before Stryker copies its sandbox. Keep the six existing `.txt` fixtures under Git-ignored `src/__tests__/data/photons-to-photos/` available locally; `npm ci` does not provide them. Jest also reads Python helper sources and `src/python/pyproject.toml` as text. These files and generated helpers are copied but never mutated; no Python execution or wheel build is needed.

Progress and scores appear in the console. Mutation runs write `reports/mutation/mutation.html` and `reports/mutation/mutation.json`, overwriting the previous reports; dry runs do not write reports. Reports and `.stryker-tmp/` are Git-ignored; sandboxes are excluded from ordinary Jest discovery and TypeScript checking. See the README's local mutation-testing section for scope and sandbox exclusions.

### Unit tests for the internal Python package:

```bash
bash <project-root>/scripts/run-python-tests.sh
```

### Local mutation tests for the internal Python package:

Run Mutmut from `<project-root>/src/python` after initializing the venv:

```bash
# Full Python package campaign; can take substantially longer than pytest
.venv/bin/mutmut run --max-children 2

# Focused aperture campaign
.venv/bin/mutmut run --max-children 2 "rayoptics_web_utils.aperture.annular*"

# Summarize results
.venv/bin/mutmut results

# Interactively browse individual mutants
.venv/bin/mutmut browse
```

Mutmut 3.7.0 covers all sources in `src/rayoptics_web_utils` and selects tests from `tests/`. Project-provided runs use `--max-children 2` to cap concurrent workers; Mutmut otherwise defaults to the host CPU count. Its `mutants/` cache and working tree are Git-ignored. Mutation testing is local-only, surviving mutants are informational, and no CI workflow or mutation-score gate is configured.

### E2E tests (Playwright):

```bash
npm run test:e2e
```

### Generate the tracked npm and Python third-party dependency license reports (after initializing the Python venv):

```bash
npm run generate:third-party-licenses
```

### Generate only the tracked Python third-party dependency license report (after initializing the Python venv):

```bash
npm run generate:python-third-party-licenses
```

### Rebuild only the browser bundle of Python packages (restart the dev server afterwards):

```bash
npm run build:pyodide-bundle
```

### Build the browser bundle of Python packages and then build the Next app:

```bash
npm run build
```

### Serve the built app locally:

```bash
npm run serve
```
