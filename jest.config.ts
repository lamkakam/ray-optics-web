/**
 * Jest configuration for canonical source tests.
 *
 * Generated static exports under `out/` are deployment artifacts rather than
 * canonical test inputs. Stryker sandboxes are excluded relative to this
 * config's root so ordinary Jest runs skip copied tests and modules (including
 * manual mocks), while Jest inside a mutation sandbox can run its suite without
 * duplicate-module collisions.
 *
 * `typebox` 1.x ships ECMAScript modules only, so its `.mjs` build is
 * transpiled by ts-jest like project sources; every other `node_modules`
 * package keeps Jest's default no-transform behavior.
 *
 * Tests run in `jest.environment.ts`, which uses the directly pinned `jsdom`
 * instead of the older version bundled with `jest-environment-jsdom`.
 */
import type { Config } from "jest";

const config: Config = {
  testEnvironment: "<rootDir>/jest.environment.ts",
  transform: {
    "^.+\\.tsx?$": [
      "ts-jest",
      {
        tsconfig: "tsconfig.test.json",
      },
    ],
    "^.+\\.mjs$": [
      "ts-jest",
      {
        tsconfig: "tsconfig.test.json",
      },
    ],
  },
  transformIgnorePatterns: ["/node_modules/(?!typebox/)"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "^comlink$": "<rootDir>/src/__mocks__/comlink.ts",
    "^pyodide$": "<rootDir>/src/__mocks__/pyodide.ts",
    "^ag-grid-react$": "<rootDir>/src/__mocks__/ag-grid-react.tsx",
    "^ag-grid-community$": "<rootDir>/src/__mocks__/ag-grid-community.ts",
    "^ag-grid-community/styles/.*$":
      "<rootDir>/src/__mocks__/ag-grid-community.ts",
    "^@visx/responsive$": "<rootDir>/src/__mocks__/@visx/responsive.tsx",
    "^echarts/core$": "<rootDir>/src/__mocks__/echarts/core.ts",
    "^echarts/charts$": "<rootDir>/src/__mocks__/echarts/charts.ts",
    "^echarts/components$": "<rootDir>/src/__mocks__/echarts/components.ts",
    "^echarts/renderers$": "<rootDir>/src/__mocks__/echarts/renderers.ts",
    "^@deck\\.gl/core$": "<rootDir>/src/__mocks__/@deck.gl/core.ts",
    "^@deck\\.gl/layers$": "<rootDir>/src/__mocks__/@deck.gl/layers.ts",
    "^@deck\\.gl/react$": "<rootDir>/src/__mocks__/@deck.gl/react.tsx",
  },
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  modulePathIgnorePatterns: ["<rootDir>/\\.stryker-tmp/"],
  testPathIgnorePatterns: [
    "<rootDir>/node_modules/",
    "<rootDir>/.next/",
    "<rootDir>/out/",
    "<rootDir>/\\.stryker-tmp/",
    "<rootDir>/src/e2e/",
  ],
};

export default config;
