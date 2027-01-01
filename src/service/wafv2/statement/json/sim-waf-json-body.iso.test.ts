import {
  assertFalse,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { SimWafInvalidParameterException } from "../../error/sim-wafv2.error.js";
import {
  simWafStatementMatches,
  type SimWafStatementMatch,
} from "../../sim-wafv2.fixture.js";
import type { SimWafJsonBodyInput } from "./sim-waf-json-body.js";

/**
 * A rule looking for `attack` in the JSON body of a request.
 */
async function attackIn(
  field: SimWafJsonBodyInput,
): Promise<(body: string) => boolean> {
  const matches: SimWafStatementMatch = await simWafStatementMatches(
    new SimAws().wafV2(),
    {
      ByteMatchStatement: {
        SearchString: "attack",
        PositionalConstraint: "CONTAINS",
        FieldToMatch: {
          JsonBody: {
            MatchPattern: { All: {} },
            MatchScope: "VALUE",
            OversizeHandling: "CONTINUE",
            ...field,
          },
        },
        TextTransformations: [{ Priority: 0, Type: "NONE" }],
      },
    },
  );

  return (body) =>
    matches(
      new Request("https://example.test/", { method: "POST" }),
      new TextEncoder().encode(body),
    );
}

describe("SimWafV2 JSON body inspection", () => {
  it.each([
    ["VALUE", '{"name":"an attack"}', true],
    ["VALUE", '{"attack":"none"}', false],
    ["KEY", '{"attack":"none"}', true],
    ["KEY", '{"name":"attack"}', false],
    ["ALL", '{"list":[1,{"attack":true}]}', true],
    ["VALUE", String.raw`{"name":"\u0061ttack"}`, true],
    ["VALUE", "", false],
  ])("inspects the %s scope of %s", async (MatchScope, body, expected) => {
    // Given a rule on one part of each element, then the body is parsed, and
    // an escaped character is the character it stands for.
    const matches = await attackIn({ MatchScope });

    assertIdentical(matches(body), expected);
  });

  it.each([
    ['{"user":{"bio":"attack"}}', true],
    ['{"user":{"bio":{"text":"attack"}}}', true],
    ['{"user":{"biography":"attack"}}', false],
    ['{"tags":["ok","attack"]}', true],
    ['{"tags":["attack","ok"]}', false],
    ['{"a/b":"attack"}', true],
    ['{"other":"attack"}', false],
  ])("inspects the included paths of %s", async (body, expected) => {
    // Given a rule including three JSON pointers.
    const matches = await attackIn({
      MatchPattern: { IncludedPaths: ["/user/bio", "/tags/1", "/a~1b"] },
    });

    // Then the values at and under them are inspected.
    assertIdentical(matches(body), expected);
  });

  it.each<[string | undefined, string, boolean]>([
    ["MATCH", '{"a":"b"', true],
    ["NO_MATCH", '{"a":"attack"', false],
    ["EVALUATE_AS_STRING", '{"a":"b" attack', true],
    [undefined, '{"a":"attack","b"', true],
    [undefined, '{"a":"b","c" "attack', false],
    ["MATCH", '"text"', true],
    ["MATCH", '{"a":1,"a":2}', true],
    ["MATCH", String.raw`{"a":"\q"}`, true],
    ["MATCH", "[".repeat(600), true],
    ["MATCH", '{"a":1 "b"::[true null -2.5e3]}', false],
  ])("falls back to %s for %s", async (fallback, body, expected) => {
    // Given a rule with a fallback for a body that will not parse.
    const matches = await attackIn({ InvalidFallbackBehavior: fallback });

    // Then a body cut short, one that is no object, one repeating a key and
    // one with an unknown escape fall back. A stray or missing separator still
    // parses. With no fallback the elements before the failure are inspected.
    assertIdentical(matches(body), expected);
  });

  it("answers for a body over the inspection limit", async () => {
    // Given a rule matching any body too large to inspect.
    const matches = await attackIn({ OversizeHandling: "MATCH" });

    // Then a large body matches with nothing in it to find.
    assertTrue(matches(`{"a":"${"x".repeat(200_000)}"}`));
  });

  it("measures the body before decoding it", async () => {
    // Given a rule passing over a body too large to inspect, and a body that
    // is at the limit without its byte order mark.
    const matches = await attackIn({ OversizeHandling: "NO_MATCH" });
    const body = '{"a":"attack"}'.padEnd(16_384, " ");

    // Then the mark takes it over the limit.
    assertTrue(matches(body));
    assertFalse(matches(`\u{FEFF}${body}`));
  });

  it.each<[string, SimWafJsonBodyInput]>([
    ["IncludedPaths", { MatchPattern: {} }],
    ["IncludedPaths", { MatchPattern: { IncludedPaths: [] } }],
    ["EVALUATE_AS_STRING", { InvalidFallbackBehavior: "CONTINUE" }],
  ])("refuses a field naming no %s", async (part, field) => {
    // When the rule is written.
    const error = await assertThrowsErrorAsync(async () => {
      await attackIn(field);
    });

    // Then it is refused as AWS refuses it.
    assertInstanceOf(error, SimWafInvalidParameterException);
    assertStringIncludes(error.message, part);
  });
});
