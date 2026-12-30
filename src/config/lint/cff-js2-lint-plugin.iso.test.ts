import eslintJs from "@eslint/js";
import {
  assertArrayEmpty,
  assertArrayIncludes,
  assertArrayEquals,
} from "@kensio/smartass";
import { ESLint, type Linter } from "eslint";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";
import { describe, it } from "vitest";

import cloudFrontFunctionsJs2 from "../eslint/cffjs2.eslint.config.js";
import { cffJs2LintPlugin, cffJs2PluginName } from "./cff-js2-lint-plugin.js";
import {
  cffJs2Violations,
  supportedCffJs2Cases,
  supportedCffJs2Source,
} from "./cff-js2-lint.fixture.js";

/**
 * The setup docs/lint/README.md shows. typescript-eslint is unregistered here,
 * as it is for a consumer who copies that example.
 */
const documentedConfig = defineConfig(
  eslintJs.configs.recommended,
  ...cloudFrontFunctionsJs2,
);

/**
 * Lints a source string through the published ESLint config, exactly as a
 * consumer's `.cff.js` file would be.
 */
async function lintCffJs2(
  source: string,
  overrideConfig: Linter.Config[] = documentedConfig,
): Promise<readonly string[]> {
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig,
  });

  const [result] = await eslint.lintText(source, {
    filePath: "handler.cff.js",
  });

  return (result?.messages ?? []).map((message) => message.ruleId ?? "");
}

describe("Linting a CloudFront Functions JS2 file", () => {
  for (const violation of cffJs2Violations) {
    it(`reports ${violation.what}`, async () => {
      // Given a CloudFront Function using something JS2 will not run
      const source = violation.source;

      // When it is linted with the published config
      const reported = await lintCffJs2(source);

      // Then the rule for that construct is among what is reported
      assertArrayIncludes(reported, `${cffJs2PluginName}/${violation.rule}`);
    });
  }

  it("stays quiet on a function that respects the restrictions", async () => {
    // Given a function using the ES 6 and ES 8 features JS2 does support
    const source = supportedCffJs2Source;

    // When it is linted with the published config
    const reported = await lintCffJs2(source);

    // Then nothing is reported, including by the rules a modern-JavaScript
    // config would otherwise apply to it
    assertArrayEmpty(reported);
  });

  for (const supported of supportedCffJs2Cases) {
    it(`allows ${supported.what}`, async () => {
      // Given a CloudFront Function using something JS2 runs happily
      const source = supported.source;

      // When it is linted with the published config
      const reported = await lintCffJs2(source);

      // Then no restriction reports it. Each of these was refused by an
      // earlier version of this config, against what the runtime documents.
      assertArrayEmpty(reported);
    });
  }

  it("reports an unused variable once in a TypeScript-aware config", async () => {
    // Given a consumer's config that already turns typescript-eslint on
    const config = defineConfig(
      eslintJs.configs.recommended,
      ...tseslint.configs.recommended,
      ...cloudFrontFunctionsJs2,
    );

    // When a function requiring a built-in module it never uses is linted
    const reported = await lintCffJs2(
      `var crypto = require("crypto");

export function handler(event) {
  console.log(event.request.uri);

  return event.request;
}
`,
      config,
    );

    // Then the only finding is the unused variable, reported by one rule
    assertArrayEquals(reported, ["no-unused-vars"]);
  });

  it("leaves a consumer's object-shorthand rule on", async () => {
    // Given a consumer's config that asks for shorthand properties
    const config = defineConfig(
      { rules: { "object-shorthand": "error" } },
      ...cloudFrontFunctionsJs2,
    );

    // When a function that writes a property out in full is linted
    const reported = await lintCffJs2(
      `export function handler(event) {
  const uri = event.request.uri;

  return { uri: uri };
}
`,
      config,
    );

    // Then the rule still reports it, since JS2 supports the shorthand
    assertArrayEquals(reported, ["object-shorthand"]);
  });

  it("covers every restriction with a case", () => {
    // Given the rules the plugin publishes
    const published = Object.keys(cffJs2LintPlugin.rules);

    // When each is looked for among the cases the tests above run
    const covered = new Set(
      cffJs2Violations.map((violation) => violation.rule),
    );

    // Then no rule ships without one, which is what stops a rule being added
    // and never exercised
    assertArrayEmpty(published.filter((rule) => !covered.has(rule)));
  });
});
