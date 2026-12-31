import {
  assertArrayEquals,
  assertIdentical,
  assertObjectEquals,
  assertStringMatches,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import { simWafPathRule, simWafWebAclDecisions } from "../sim-wafv2.fixture.js";
import { simWafRuleFactory } from "../web-acl/sim-waf-rule.factory.js";
import type { SimWafHeader } from "../web-acl/sim-waf-custom-response.type.js";

const placeholder = (namespace: string): string => `\${${namespace}}`;

const request = new Request("https://example.test/api");

describe("SimWafV2 headers and label placeholders", () => {
  it("inserts the headers of a default Allow action", async () => {
    // Given a web ACL whose default action inserts a header, with a rule that
    // counts and inserts one too.
    const insert = (name: string): object => ({
      CustomRequestHandling: { InsertHeaders: [{ Name: name, Value: "yes" }] },
    });
    const decide = await simWafWebAclDecisions(
      new SimAws().wafV2(),
      [simWafPathRule("/api", { Action: { Count: insert("counted") } })],
      { DefaultAction: { Allow: insert("allowed") } },
    );

    // When a request no rule decides goes through.
    const decision = decide(request);

    // Then the origin receives both, under the prefix AWS gives them.
    assertIdentical(decision.action, "ALLOW");
    assertArrayEquals(
      decision.insertedHeaders.map(({ name }: SimWafHeader) => name),
      ["x-amzn-waf-counted", "x-amzn-waf-allowed"],
    );
  });

  it("fills in the labels of a namespace", async () => {
    // Given a rule adding two labels and forwarding what is in the namespace.
    const decide = await simWafWebAclDecisions(
      new SimAws().wafV2(),
      [
        simWafPathRule("/api", {
          Action: {
            Count: {
              CustomRequestHandling: {
                InsertHeaders: [
                  {
                    Name: "signals",
                    Value: `s=${placeholder("awswaf:888888888888:webacl:signals:team:")}`,
                  },
                  { Name: "none", Value: placeholder("awswaf:managed:") },
                  { Name: "client", Value: placeholder("awswaf:ip:") },
                  { Name: "id", Value: placeholder("awswaf:request_id:") },
                  {
                    Name: "many",
                    Value: placeholder("awswaf:managed:").repeat(11),
                  },
                ],
              },
            },
          },
          RuleLabels: [{ Name: "team:api" }, { Name: "team:eu:west" }],
        }),
      ],
      { Name: "signals" },
    );

    // When a request picks up both labels.
    const { insertedHeaders } = decide(request);
    const { "x-amzn-waf-id": requestId = "", ...headers } = Object.fromEntries(
      insertedHeaders.map(({ name, value }) => [name, value]),
    );

    // Then the header lists them without the namespace. A namespace with no
    // label leaves nothing, and AWS fills in the first ten placeholders of a
    // value only.
    assertObjectEquals(headers, {
      "x-amzn-waf-signals": "s=api,eu:west",
      "x-amzn-waf-none": "",
      "x-amzn-waf-client": "127.0.0.1",
      "x-amzn-waf-many": placeholder("awswaf:managed:"),
    });
    assertStringMatches(requestId, /^[\da-f-]{36}$/u);
  });

  it("fills in a custom response", async () => {
    // Given a rule blocking with a response that names the client.
    const decide = await simWafWebAclDecisions(
      new SimAws().wafV2(),
      [
        {
          ...simWafRuleFactory.make(),
          Action: {
            Block: {
              CustomResponse: {
                ResponseCode: 429,
                CustomResponseBodyKey: "slow",
                ResponseHeaders: [
                  { Name: "x-client", Value: placeholder("awswaf:ip:") },
                  { Name: "x-id", Value: placeholder("awswaf:request_id:") },
                ],
              },
            },
          },
        },
      ],
      {
        CustomResponseBodies: {
          slow: {
            ContentType: "TEXT_PLAIN",
            Content: `Slow down ${placeholder("awswaf:ip:")} ${placeholder("awswaf:request_id:")}`,
          },
        },
      },
    );

    // When a request is blocked.
    const { blocked } = decide(request);

    // Then the body and the headers carry the same address and identifier.
    const [client, id] = blocked?.headers ?? [];

    assertIdentical(client?.value, "127.0.0.1");
    assertIdentical(blocked?.body, `Slow down 127.0.0.1 ${String(id?.value)}`);
  });
});
