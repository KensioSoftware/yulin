import {
  assertArrayLength,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsError,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import type { SimElbV2RuleConditionInput } from "../../command/rule/rule-condition.command.js";
import { SimElbV2ValidationError } from "../../error/sim-elbv2.error.js";
import { SimElbV2RuleCondition } from "./sim-elbv2-rule-condition.js";

describe("The limits on the conditions of one sim ELBv2 rule", () => {
  function refusalOf(
    conditions: readonly SimElbV2RuleConditionInput[],
  ): string {
    const error = assertThrowsError(() =>
      SimElbV2RuleCondition.readAll(conditions),
    );

    assertInstanceOf(error, SimElbV2ValidationError);

    return error.message;
  }

  it("takes several conditions on a header or a query string", () => {
    // Given two conditions on headers and two on the query string.
    const conditions = SimElbV2RuleCondition.readAll([
      {
        Field: "http-header",
        HttpHeaderConfig: { HttpHeaderName: "x-tier", Values: ["gold"] },
      },
      {
        Field: "http-header",
        HttpHeaderConfig: { HttpHeaderName: "x-region", Values: ["eu"] },
      },
      {
        Field: "query-string",
        QueryStringConfig: { Values: [{ Value: "a" }] },
      },
      {
        Field: "query-string",
        QueryStringConfig: { Values: [{ Value: "b" }] },
      },
    ]);

    // Then a rule can hold all of them.
    assertArrayLength(conditions, 4);
  });

  it("refuses a second condition on any other field", () => {
    // Given two path pattern conditions, which could never both be meant.
    const message = refusalOf([
      { Field: "path-pattern", Values: ["/a"] },
      { Field: "path-pattern", Values: ["/b"] },
    ]);

    // Then the rule is refused.
    assertStringIncludes(message, "only have one 'path-pattern' condition");
  });

  it("refuses a sixth value across all of a rule's conditions", () => {
    // Given a rule with three values on one condition and three on another.
    const message = refusalOf([
      { Field: "path-pattern", Values: ["/a", "/b", "/c"] },
      {
        Field: "http-request-method",
        HttpRequestMethodConfig: { Values: ["GET", "HEAD", "POST"] },
      },
    ]);

    // Then the values are counted together.
    assertStringIncludes(message, "5 condition values, and this one has 6");
  });

  it("refuses a seventh wildcard across all of a rule's conditions", () => {
    // Given a rule with wildcards in a path, and in both halves of a query
    // string pair whose escaped star is not one.
    const message = refusalOf([
      { Field: "path-pattern", Values: ["/*/*/*/?"] },
      {
        Field: "query-string",
        QueryStringConfig: {
          Values: [{ Key: "a*", Value: String.raw`\**?` }],
        },
      },
    ]);

    // Then the wildcards are counted together.
    assertStringIncludes(message, "6 condition wildcards, and this one has 7");
  });

  it("refuses a fourth value on one condition", () => {
    // Given one condition holding more values than a condition can, in a rule
    // that has room for them.
    const message = refusalOf([
      {
        Field: "path-pattern",
        PathPatternConfig: { Values: ["/a", "/b", "/c", "/d"] },
      },
    ]);

    // Then the condition is named.
    assertStringIncludes(message, "The 'path-pattern' condition has 4 values");
  });

  it("refuses regular expressions on a field that is not matched by one", () => {
    // Given a source IP, a request method and a query string condition, each
    // carrying a regular expression beside a value the field does take.
    const messages = [
      {
        Field: "source-ip",
        SourceIpConfig: { Values: ["10.0.0.0/8"], RegexValues: ["^10"] },
      },
      {
        Field: "http-request-method",
        HttpRequestMethodConfig: { Values: ["GET"], RegexValues: ["^G"] },
      },
      {
        Field: "query-string",
        QueryStringConfig: { Values: [{ Value: "a" }] },
        RegexValues: ["^a"],
      },
    ].map((condition) => refusalOf([condition]));

    // Then each is refused, where it would otherwise be ignored.
    for (const message of messages) {
      assertStringIncludes(message, "does not take RegexValues");
    }
  });

  it("refuses an empty regular expression", () => {
    // Given one, which would match every request.
    const message = refusalOf([
      { Field: "path-pattern", PathPatternConfig: { RegexValues: [""] } },
    ]);

    // Then it is refused.
    assertStringIncludes(message, "cannot be empty");
  });
});
