import {
  assertFalse,
  assertIdentical,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import {
  createSimWafWebAcl,
  simWafStatementMatches,
} from "../sim-wafv2.fixture.js";
import { simWafCreateWebAclFactory } from "../command/web-acl/sim-waf-create-web-acl.factory.js";
import { simWafRuleFactory } from "../web-acl/sim-waf-rule.factory.js";
import type { SimWafStatementInput } from "./sim-waf-statement.type.js";
import type { SimWafFieldToMatchInput } from "./sim-waf-field-to-match.type.js";

/** A statement looking for `attack` in one field. */
const attackIn = (
  FieldToMatch: SimWafFieldToMatchInput,
): SimWafStatementInput => ({
  ByteMatchStatement: {
    SearchString: "attack",
    PositionalConstraint: "CONTAINS",
    FieldToMatch,
    TextTransformations: [{ Priority: 0, Type: "NONE" }],
  },
});

const byName = (names: readonly string[]): SimWafFieldToMatchInput => ({
  Cookies: {
    MatchPattern: { IncludedCookies: names },
    MatchScope: "VALUE",
    OversizeHandling: "CONTINUE",
  },
});

const allHeaders = (OversizeHandling: string): SimWafFieldToMatchInput => ({
  Headers: {
    MatchPattern: { All: {} },
    MatchScope: "ALL",
    OversizeHandling,
  },
});

describe("SimWafV2 field readers", () => {
  it.each([
    ["https://example.test/#attack", undefined, true],
    ["https://example.test/#ok", "MATCH", false],
    ["https://example.test/", undefined, false],
    ["https://example.test/", "NO_MATCH", false],
    ["https://example.test/", "MATCH", true],
  ])(
    "reads the fragment of %s, falling back to %s",
    async (url, fallback, expected) => {
      // Given a rule on the URL fragment.
      const matches = await simWafStatementMatches(
        new SimAws().wafV2(),
        attackIn({ UriFragment: { FallbackBehavior: fallback } }),
      );

      // Then the fallback decides for a URL without one.
      assertIdentical(matches(new Request(url)), expected);
    },
  );

  it("refuses a fragment fallback that is not one", async () => {
    // When a rule falls back to something else.
    const error = await assertThrowsErrorAsync(async () =>
      simWafStatementMatches(
        new SimAws().wafV2(),
        attackIn({ UriFragment: { FallbackBehavior: "SKIP" } }),
      ),
    );

    // Then it is refused.
    assertStringIncludes(error.message, "MATCH or NO_MATCH");
  });

  it("matches cookie names by their case", async () => {
    // Given rules on two spellings of a cookie name.
    const waf = new SimAws().wafV2();
    const same = await simWafStatementMatches(waf, attackIn(byName(["Sid"])));
    const other = await simWafStatementMatches(waf, attackIn(byName(["sid"])));
    const request = new Request("https://example.test/", {
      headers: { cookie: "Sid=attack" },
    });

    // Then only the spelling that was sent matches.
    assertTrue(same(request));
    assertFalse(other(request));
  });

  it.each([
    ["CONTINUE", false],
    ["MATCH", true],
    ["NO_MATCH", false],
  ])("reads 200 headers and then takes %s", async (handling, expected) => {
    // Given a rule on every header.
    const matches = await simWafStatementMatches(
      new SimAws().wafV2(),
      attackIn(allHeaders(handling)),
    );

    // When a request sends 201, with the match in the last by name.
    const headers = new Headers({ zz: "attack" });

    for (let index = 0; index < 200; index += 1) {
      headers.set(`h${index}`, "a");
    }

    // Then the last is not read, and the oversize handling decides.
    assertIdentical(
      matches(new Request("https://example.test/", { headers })),
      expected,
    );
  });

  it("reads the base64 search string a template can give", async () => {
    // Given a byte match written the way CloudFormation allows.
    const matches = await simWafStatementMatches(new SimAws().wafV2(), {
      ByteMatchStatement: {
        SearchStringBase64: "YXR0YWNr",
        PositionalConstraint: "CONTAINS",
        FieldToMatch: { UriPath: {} },
        TextTransformations: [{ Priority: 0, Type: "NONE" }],
      },
    });

    // Then the decoded string is what it looks for.
    assertTrue(matches(new Request("https://example.test/attack")));
  });

  it("refuses a pre-parse transformation on another field", async () => {
    // When a rule on the path transforms the query string.
    const error = await assertThrowsErrorAsync(async () =>
      simWafStatementMatches(new SimAws().wafV2(), {
        ByteMatchStatement: {
          ...attackIn({ UriPath: {} }).ByteMatchStatement,
          PreParseTextTransformations: [{ Priority: 0, Type: "NONE" }],
        },
      }),
    );

    // Then it is refused.
    assertStringIncludes(error.message, "SingleQueryArgument");
  });

  it.each<[string, SimWafStatementInput, number]>([
    ["a country", { GeoMatchStatement: { CountryCodes: ["FR"] } }, 1],
    ["a network", { AsnMatchStatement: { AsnList: [1] } }, 1],
    [
      "a rate limit on two custom keys",
      {
        RateBasedStatement: {
          Limit: 10,
          AggregateKeyType: "CUSTOM_KEYS",
          CustomKeys: [{ HTTPMethod: {} }, { UriPath: {} }],
        },
      },
      62,
    ],
    [
      "a JSON body",
      attackIn({
        JsonBody: {
          MatchPattern: { All: {} },
          MatchScope: "ALL",
          OversizeHandling: "CONTINUE",
        },
      }),
      20,
    ],
  ])("charges what AWS does for %s", async (_, Statement, capacity) => {
    // Given a web ACL with one rule.
    const waf = new SimAws().wafV2();
    const { ARN } = await createSimWafWebAcl(
      waf,
      simWafCreateWebAclFactory.make({
        Rules: [{ ...simWafRuleFactory.make(), Statement }],
      }),
    );

    // Then its capacity is the documented one.
    assertIdentical(waf.findWebAclByArn(ARN)?.capacity, capacity);
  });
});
