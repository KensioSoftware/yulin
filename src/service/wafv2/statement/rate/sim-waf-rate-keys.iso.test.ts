import {
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import { SimWafInvalidParameterException } from "../../error/sim-wafv2.error.js";
import { createSimWafWebAcl, simWafPathRule } from "../../sim-wafv2.fixture.js";
import { simWafCreateWebAclFactory } from "../../command/web-acl/sim-waf-create-web-acl.factory.js";
import { simWafRuleFactory } from "../../web-acl/sim-waf-rule.factory.js";
import type {
  SimWafRateBasedStatementInput,
  SimWafRateCustomKeyInput,
} from "../sim-waf-rate-based.type.js";

interface SentRequest {
  readonly path?: string;
  readonly method?: string;
  readonly headers?: Record<string, string>;
  readonly sourceIp?: string;
}

const forwarded = {
  HeaderName: "X-Forwarded-For",
  FallbackBehavior: "MATCH",
};

/**
 * Fill one aggregation instance to its limit with a first request, and answer
 * with what the rule does to the next request.
 */
async function afterLimit(
  statement: Partial<SimWafRateBasedStatementInput>,
  first: SentRequest,
): Promise<(next: SentRequest) => string> {
  const waf = new SimAws().wafV2();
  waf.clientOrigins().onAddress("203.0.113.0/24", { asn: 64_500 });
  const { ARN: webAclArn } = await createSimWafWebAcl(
    waf,
    simWafCreateWebAclFactory.make({
      Rules: [
        simWafPathRule("/api", {
          Priority: 0,
          Action: { Count: {} },
          RuleLabels: [{ Name: "area:api" }],
        }),
        {
          ...simWafRuleFactory.make({ Priority: 1 }),
          Statement: {
            RateBasedStatement: {
              Limit: 10,
              AggregateKeyType: "CUSTOM_KEYS",
              ...statement,
            },
          },
        },
      ],
    }),
  );
  const send = (sent: SentRequest): string =>
    waf.evaluateRequest({
      webAclArn,
      request: new Request(`https://example.test${sent.path ?? "/"}`, {
        method: sent.method ?? "GET",
        headers: sent.headers ?? {},
      }),
      ...(sent.sourceIp !== undefined && { sourceIp: sent.sourceIp }),
    }).action;

  for (let count = 0; count < 10; count += 1) {
    assertIdentical(send(first), "ALLOW");
  }

  return send;
}

describe("SimWafV2 rate limit aggregation keys", () => {
  it.each<
    [string, SimWafRateCustomKeyInput, SentRequest, SentRequest, SentRequest]
  >([
    [
      "Header",
      {
        Header: {
          Name: "X-Tenant",
          TextTransformations: [{ Priority: 0, Type: "LOWERCASE" }],
        },
      },
      { headers: { "x-tenant": "One" } },
      { headers: { "x-tenant": "ONE" } },
      { headers: { "x-tenant": "two" } },
    ],
    [
      "Cookie",
      { Cookie: { Name: "sid" } },
      { headers: { cookie: "sid=1" } },
      { headers: { cookie: "a=b; sid=1" } },
      { headers: { cookie: "sid=2" } },
    ],
    [
      "QueryArgument",
      { QueryArgument: { Name: "id" } },
      { path: "/?id=1" },
      { path: "/?x=1&id=1" },
      { path: "/?id=2" },
    ],
    [
      "QueryString",
      { QueryString: {} },
      { path: "/?id=1" },
      { path: "/other?id=1" },
      { path: "/" },
    ],
    [
      "UriPath",
      { UriPath: {} },
      { path: "/a?x=1" },
      { path: "/a?x=2" },
      { path: "/b" },
    ],
    [
      "HTTPMethod",
      { HTTPMethod: {} },
      { method: "POST" },
      { method: "POST", path: "/other" },
      { method: "GET" },
    ],
    [
      "ASN",
      { ASN: {} },
      { sourceIp: "203.0.113.1" },
      { sourceIp: "203.0.113.2" },
      { sourceIp: "198.51.100.1" },
    ],
    [
      "LabelNamespace",
      { LabelNamespace: { Namespace: "area:" } },
      { path: "/api/a" },
      { path: "/api/b" },
      { path: "/" },
    ],
  ])("counts by the %s custom key", async (_, key, first, same, other) => {
    // Given a rate limit counting by one part of the request, at its limit.
    const send = await afterLimit({ CustomKeys: [key] }, first);

    // Then a request with another value, or without one, is counted apart from
    // it, and one more with the same value goes over.
    assertIdentical(send(other), "ALLOW");
    assertIdentical(send(same), "BLOCK");
  });

  it("counts each combination of custom keys apart", async () => {
    // Given a limit on the client and the tenant together.
    const first = { sourceIp: "203.0.113.1", headers: { "x-tenant": "one" } };
    const send = await afterLimit(
      { CustomKeys: [{ IP: {} }, { Header: { Name: "x-tenant" } }] },
      first,
    );

    // Then the pair is what goes over.
    assertIdentical(send({ ...first, sourceIp: "203.0.113.2" }), "ALLOW");
    assertIdentical(send({ ...first, headers: {} }), "ALLOW");
    assertIdentical(send(first), "BLOCK");
  });

  it.each<[string, Partial<SimWafRateBasedStatementInput>]>([
    [
      "FORWARDED_IP",
      { AggregateKeyType: "FORWARDED_IP", ForwardedIPConfig: forwarded },
    ],
    [
      "ForwardedIP",
      {
        CustomKeys: [{ ForwardedIP: {} }, { HTTPMethod: {} }],
        ForwardedIPConfig: forwarded,
      },
    ],
  ])("counts by the forwarded address with %s", async (_, statement) => {
    // Given a limit reached by one address behind a proxy.
    const first = { headers: { "x-forwarded-for": "203.0.113.1, 10.0.0.1" } };
    const send = await afterLimit(statement, first);

    // Then another address behind the same proxy is counted apart, and a
    // request with no header is not counted.
    assertIdentical(
      send({ headers: { "x-forwarded-for": "203.0.113.2" } }),
      "ALLOW",
    );
    assertIdentical(send({}), "ALLOW");
    assertIdentical(send(first), "BLOCK");
  });

  it.each([
    ["MATCH", "BLOCK"],
    ["NO_MATCH", "ALLOW"],
  ])("treats a malformed address as %s", async (fallback, action) => {
    // Given a limit by forwarded network, reached by requests with no valid
    // address.
    const send = await afterLimit(
      {
        CustomKeys: [{ ASN: {} }],
        ForwardedIPConfig: { ...forwarded, FallbackBehavior: fallback },
      },
      { headers: { "x-forwarded-for": "unknown" } },
    );

    // Then they are counted together or not at all.
    assertIdentical(send({ headers: { "x-forwarded-for": "-" } }), action);
  });

  it.each<[string, Partial<SimWafRateBasedStatementInput>]>([
    ["one to 5 CustomKeys", {}],
    [
      "one to 5 CustomKeys",
      { CustomKeys: Array.from({ length: 6 }, () => ({ HTTPMethod: {} })) },
    ],
    ["combined with another kind", { CustomKeys: [{ IP: {} }] }],
    ["Cookie custom key needs", { CustomKeys: [{ Cookie: {} }] }],
    ["needs a Namespace", { CustomKeys: [{ LabelNamespace: {} }] }],
    ["ForwardedIPConfig", { AggregateKeyType: "FORWARDED_IP" }],
  ])("refuses keys AWS refuses (%s)", async (reason, statement) => {
    // When the rule is written.
    const error = await assertThrowsErrorAsync(async () => {
      await afterLimit(statement, {});
    });

    // Then it is refused with the reason.
    assertInstanceOf(error, SimWafInvalidParameterException);
    assertStringIncludes(error.message, reason);
  });

  it("refuses a rate limit that allows what goes over it", async () => {
    // When a rate-based rule takes Allow.
    const error = await assertThrowsErrorAsync(async () => {
      await createSimWafWebAcl(
        new SimAws().wafV2(),
        simWafCreateWebAclFactory.make({
          Rules: [
            {
              ...simWafRuleFactory.make(),
              Action: { Allow: {} },
              Statement: {
                RateBasedStatement: { Limit: 10, AggregateKeyType: "IP" },
              },
            },
          ],
        }),
      );
    });

    // Then it is refused.
    assertStringIncludes(error.message, "except Allow");
  });
});
