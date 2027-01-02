# AGENTS.md

## Project Overview

**ray-optics-web** is a web-based GUI for RayOptics. It is ALL CLIENT SIDE. NO BACKEND SERVER.

## Rules

- Before working on files under `<project-root>/src/python/`, always use venv by running `source <project-root>/src/python/.venv/bin/activate`. Always check with `which pip`, `which pip3`, `which python` and `which python3` to ensure you are using the venv before running any Python script

- Use TDD for application code changes, including new features, bug fixes, and behavior-changing refactors: write or update the test first, verify it fails for the expected reason, then implement the change until it passes

- Don't use TDD for configuration or tooling-only changes or build, CI/CD configuration

- Don't unit test static styling or assert implementation details such as CSS classes, colors, spacing, or dimensions. Test behavior and state-driven UI changes.

- Use `act(...)` only when the test directly causes a React state update through an API or callback that is not already wrapped by the testing library. Don't wrap `render`, `userEvent`, `fireEvent`, `waitFor`, assertions, or entire test bodies in `act(...)`. Prefer `userEvent`, `render`, and `waitFor` over manual `act` calls.

- Always work on a feature branch. Never work on main branch

- Never push to main branch. Always push to a feature branch and open a PR for human approval

- All type checking, linting and formatting (commands specified in the skill of "commands-for-development") must be passed

- TypeScript, TSX, and Python specifications are embedded in their source files. Symbol-specific documentation belongs at the narrowest corresponding function, component, class, type, interface, or constant; reserve the file header or module docstring for genuinely module-wide documentation. Read the relevant embedded documentation before planning or implementation. JavaScript (including MJS) and shell specifications remain in `<FILENAME_INCLUDING_FILENAME_EXTENSION>.md` sidecars. The generated `src/shared/lib/python-export/generated/pythonExportApertureHelpers.ts` also retains its sidecar because its source is generated.

- Always update the corresponding embedded declaration or module documentation after changing TypeScript, TSX, or Python source code. Continue to update sidecar specifications after changing JavaScript, MJS, or shell source code. Update `src/shared/lib/python-export/generated/pythonExportApertureHelpers.ts.md` when its generated contract changes; do not edit the generated source directly.

- In TypeScript, use `undefined` instead of `null` whenever possible

- When including link to any GitHub page, always use the domain name `redirect.github.com`. Never use the domain name of `github.com`

- End your commit message with "Co-Authored-By: <model-name-with-precise-version-number> with an email address "noreply@<domain-name>" for auditing purpose (eg. "Co-Authored-By: GPT-5.6-sol <noreply@openai.com>" if you're `GPT-5.6-sol` or "Co-Authored-By: GPT-5.6-luna <noreply@openai.com>" if you're `GPT-5.6-luna`)

- Use `gh` outside the sandbox when making a Pull Request

- Don't add verification section or test result section to the Pull Request body as tests are always run as a part of CI anyway

- Don't add any test for checking the concrete version of this project or of the internal Python package

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
