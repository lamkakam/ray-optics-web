/**
 * Jest environment backed by the project's directly pinned `jsdom`.
 *
 * @remarks
 * `jest-environment-jsdom` bundles an older jsdom major with a vulnerable
 * `parse5`. Jest's abstract environment accepts the jsdom module as an
 * argument, so the version is controlled by this project's `package.json`.
 */
import type {
  EnvironmentContext,
  JestEnvironmentConfig,
} from "@jest/environment";
import BaseEnvironment from "@jest/environment-jsdom-abstract";
import * as jsdom from "jsdom";

/** Supplies the project's jsdom to Jest's abstract jsdom environment. */
export default class JSDOMEnvironment extends BaseEnvironment {
  constructor(config: JestEnvironmentConfig, context: EnvironmentContext) {
    super(config, context, jsdom);
  }
}
