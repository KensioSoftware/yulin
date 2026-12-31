import {
  assertFalse,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsError,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import type { SimElbV2RuleConditionInput } from "../../../command/rule/rule-condition.command.js";
import { SimElbV2ValidationError } from "../../../error/sim-elbv2.error.js";
import { SimElbV2RuleCondition } from "../sim-elbv2-rule-condition.js";
import { simElbV2MatchableRequestFactory } from "./sim-elbv2-matchable-request.factory.js";

describe("Matching a sim ELBv2 rule condition on more than the host and path", () => {
  const request = simElbV2MatchableRequestFactory;

  function refusalOf(input: SimElbV2RuleConditionInput): string {
    const error = assertThrowsError(() => SimElbV2RuleCondition.read(input));

    assertInstanceOf(error, SimElbV2ValidationError);

    return error.message;
  }

  it("matches a header by name and wildcard, without regard to case", () => {
    // Given a condition on the User-Agent header.
    const condition = SimElbV2RuleCondition.read({
      Field: "http-header",
      HttpHeaderConfig: {
        HttpHeaderName: "User-Agent",
        Values: ["*Chrome*", "curl/?"],
      },
    });

    // When requests with that header, another value and no header arrive.
    // Then either value claims a request, and an absent header never does.
    const matches = (headers: Record<string, string>): boolean =>
      condition.matches(request.make({ headers }));

    assertTrue(matches({ "user-agent": "Mozilla/5.0 chrome/140" }));
    assertTrue(matches({ "user-agent": "CURL/8" }));
    assertFalse(matches({ "user-agent": "curl/8.1" }));
    assertFalse(matches({ accept: "chrome" }));
  });

  it("matches a request method exactly", () => {
    // Given a condition on two methods, one of them a custom one.
    const condition = SimElbV2RuleCondition.read({
      Field: "http-request-method",
      HttpRequestMethodConfig: { Values: ["POST", "CUSTOM-METHOD"] },
    });

    // When requests with those methods and another one arrive.
    // Then only the listed ones match.
    assertTrue(condition.matches(request.make({ method: "POST" })));
    assertTrue(condition.matches(request.make({ method: "CUSTOM-METHOD" })));
    assertFalse(condition.matches(request.make({ method: "GET" })));
  });

  it("matches a query string by key and value, or by value alone", () => {
    // Given a condition on one pair, and on a value under any key.
    const condition = SimElbV2RuleCondition.read({
      Field: "query-string",
      QueryStringConfig: {
        Values: [{ Key: "version", Value: "v?" }, { Value: "*example*" }],
      },
    });

    // When query strings carrying each of them, and neither, arrive.
    const matches = (query: string): boolean =>
      condition.matches(request.make({ query }));

    // Then the pair needs its own key, and a repeated key is looked at each
    // time it appears.
    assertTrue(matches("page=2&VERSION=V1"));
    assertTrue(matches("version=beta&version=v2"));
    assertTrue(matches("any=an-example-value"));
    assertFalse(matches("release=v1"));
    assertFalse(matches("example"));
    assertFalse(matches(""));
  });

  it("matches an escaped wildcard in a query string as itself", () => {
    // Given a condition on a literal star, and a percent escape.
    const star = SimElbV2RuleCondition.read({
      Field: "query-string",
      QueryStringConfig: { Values: [{ Key: "q", Value: String.raw`a\*b` }] },
    });
    const escaped = SimElbV2RuleCondition.read({
      Field: "query-string",
      QueryStringConfig: { Values: [{ Key: "q", Value: "a%20b" }] },
    });

    // When query strings holding them arrive.
    // Then the star is not a wildcard, and the query string is compared as it
    // was sent.
    assertTrue(star.matches(request.make({ query: "q=a*b" })));
    assertFalse(star.matches(request.make({ query: "q=axxb" })));
    assertTrue(escaped.matches(request.make({ query: "q=a%20b" })));
  });

  it("matches the address a request came from against CIDR ranges", () => {
    // Given a condition on an IPv4 and an IPv6 range.
    const condition = SimElbV2RuleCondition.read({
      Field: "source-ip",
      SourceIpConfig: { Values: ["192.0.2.0/24", "2001:db8::/32"] },
    });

    // When requests from inside and outside them arrive, one of the outsiders
    // claiming an inside address in X-Forwarded-For.
    // Then the connection's own address is what decides.
    assertTrue(condition.matches(request.make({ sourceIp: "192.0.2.10" })));
    assertTrue(condition.matches(request.make({ sourceIp: "2001:db8::1" })));
    assertFalse(
      condition.matches(
        request.make({
          sourceIp: "198.51.100.1",
          headers: { "x-forwarded-for": "192.0.2.10" },
        }),
      ),
    );
  });

  it("matches a host, a path and a header against regular expressions", () => {
    // Given a regular expression condition on each field that takes one, in
    // both of the forms ELB writes them in.
    const host = SimElbV2RuleCondition.read({
      Field: "host-header",
      HostHeaderConfig: { RegexValues: [String.raw`^(.*)\.example\.com$`] },
    });
    const path = SimElbV2RuleCondition.read({
      Field: "path-pattern",
      RegexValues: [String.raw`^\/api\/[(?=)\d]+$`],
    });
    const header = SimElbV2RuleCondition.read({
      Field: "http-header",
      HttpHeaderConfig: { HttpHeaderName: "x-tier", RegexValues: ["gold"] },
    });

    // When requests on each side of each expression arrive.
    // Then the path alone is compared with regard to case, and an expression
    // with no anchors matches part of a value.
    assertTrue(host.matches(request.make({ host: "SHOP.example.com" })));
    assertFalse(host.matches(request.make({ host: "example.com" })));
    assertTrue(path.matches(request.make({ path: "/api/42" })));
    assertFalse(path.matches(request.make({ path: "/API/42" })));
    assertTrue(
      header.matches(request.make({ headers: { "x-tier": "Golden" } })),
    );
  });

  it("refuses a regular expression ELB does not support", () => {
    // Given expressions using what ELB leaves out, and one that is malformed.
    const refusals = [
      ["^/(?!admin)", "a lookaround"],
      ["(?<=/)a", "a lookaround"],
      [String.raw`(a)\1`, "a backreference"],
      [String.raw`\p{L}+`, "a Unicode character class"],
      [String.raw`[a\p{L}]`, "a Unicode character class"],
      ["a++", "cannot be compiled"],
      ["a".repeat(129), "at most 128"],
    ] as const;

    // When a rule is written with each.
    // Then it is refused, naming what is wrong with it.
    for (const [expression, reason] of refusals) {
      assertStringIncludes(
        refusalOf({
          Field: "path-pattern",
          PathPatternConfig: { RegexValues: [expression] },
        }),
        reason,
      );
    }
  });

  it("refuses a condition carrying values and regular expressions", () => {
    // Given a host header condition with both.
    const message = refusalOf({
      Field: "host-header",
      HostHeaderConfig: {
        Values: ["shop.example.com"],
        RegexValues: ["^shop"],
      },
    });

    // Then it is refused, since a condition is matched one way.
    assertStringIncludes(message, "carries both");
  });

  it("refuses a value its field does not take", () => {
    // Given a value each field refuses.
    const refusals: readonly (readonly [SimElbV2RuleConditionInput, string])[] =
      [
        [{ Field: "host-header", Values: ["shop_1.example.com"] }, "not valid"],
        [{ Field: "path-pattern", Values: ["/a b"] }, "not valid"],
        [
          {
            Field: "http-request-method",
            HttpRequestMethodConfig: { Values: ["G*"] },
          },
          "not valid",
        ],
        [
          {
            Field: "http-request-method",
            HttpRequestMethodConfig: { Values: ["A".repeat(41)] },
          },
          "at most 40",
        ],
        [
          { Field: "http-request-method", Values: ["GET"] },
          "at least one value",
        ],
        [
          { Field: "http-header", HttpHeaderConfig: { Values: ["a"] } },
          "HttpHeaderName",
        ],
        [
          {
            Field: "http-header",
            HttpHeaderConfig: { HttpHeaderName: "x tier", Values: ["a"] },
          },
          "HttpHeaderName",
        ],
        [
          {
            Field: "http-header",
            HttpHeaderConfig: { HttpHeaderName: "Host", Values: ["a"] },
          },
          "'host-header' condition",
        ],
        [{ Field: "query-string" }, "at least one value"],
        [
          {
            Field: "query-string",
            QueryStringConfig: { Values: [{ Key: "version" }] },
          },
          "requires a Value",
        ],
        [{ Field: "source-ip" }, "at least one value"],
      ];

    // When each is read.
    // Then it is refused, saying why.
    for (const [input, reason] of refusals) {
      assertStringIncludes(refusalOf(input), reason);
    }
  });

  it("refuses a source IP that is not a range ELB takes", () => {
    // Given an address with no prefix, two prefixes too long, something that is
    // not an address, and the one range ELB refuses.
    for (const range of [
      "192.0.2.1",
      "192.0.2.0/33",
      "2001:db8::/129",
      "shop/24",
      "255.255.255.255/32",
    ]) {
      // When each is read, then it is refused.
      assertStringIncludes(
        refusalOf({ Field: "source-ip", SourceIpConfig: { Values: [range] } }),
        "CIDR format",
      );
    }
  });
});
