import {
  assertArrayEmpty,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertResponseStatus,
  assertStringIncludes,
  assertThrowsErrorAsync,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import type { SimElbV2RuleTransformInput } from "../command/rule/rule-transform.command.js";
import {
  SimElbV2UnsimulatedInputException,
  SimElbV2ValidationError,
} from "../error/sim-elbv2.error.js";
import type { SimElbV2Event } from "./sim-elbv2-event.type.js";
import { simElbV2Fetch } from "./sim-elbv2-fetch.js";
import { simElbV2LambdaTargetFactory } from "./sim-elbv2-lambda-target.factory.js";

describe("Rewriting a sim ELBv2 request before it is forwarded", () => {
  function urlRewrite(
    Regex: string,
    Replace: string,
  ): SimElbV2RuleTransformInput {
    return {
      Type: "url-rewrite",
      UrlRewriteConfig: { Rewrites: [{ Regex, Replace }] },
    };
  }

  function hostRewrite(
    Regex: string,
    Replace: string,
  ): SimElbV2RuleTransformInput {
    return {
      Type: "host-header-rewrite",
      HostHeaderRewriteConfig: { Rewrites: [{ Regex, Replace }] },
    };
  }

  /**
   * Put a rule with transforms on a load balancer whose function answers with
   * the event it was given, and answer with the rule's ARN and the host name.
   */
  async function transformingRule(
    simAws: SimAws,
    Transforms: readonly SimElbV2RuleTransformInput[],
  ): Promise<{ readonly ruleArn: string; readonly dnsName: string }> {
    const loadBalancer = await simElbV2LambdaTargetFactory.make(
      {
        handler: (event: SimElbV2Event) => ({
          statusCode: 200,
          body: JSON.stringify(event),
        }),
      },
      simAws,
    );
    const elbV2 = simAws.elbV2();
    const listener = elbV2.findListenerOnPort(loadBalancer.arn, 80);
    assertNonNullable(listener, "the listener on port 80");

    const created = await elbV2.createRule({
      input: {
        ListenerArn: listener.arn,
        Priority: 10,
        Conditions: [{ Field: "path-pattern", Values: ["/api/*"] }],
        Actions: listener.defaultActions.map((action) => action.view()),
        Transforms,
      },
    });
    const ruleArn = created.Rules?.[0]?.RuleArn;
    assertNonNullable(ruleArn, "the rule's ARN");

    return { ruleArn, dnsName: loadBalancer.dnsName };
  }

  async function eventFor(simAws: SimAws, url: string): Promise<SimElbV2Event> {
    const response = await simElbV2Fetch(simAws, url);
    assertResponseStatus(response, 200, await describeResponse(response));

    return (await response.json()) as SimElbV2Event;
  }

  it("rewrites the path and query a target is sent", async () => {
    // Given a rule taking a version out of the path and into the query.
    const simAws = new SimAws();
    const { dnsName } = await transformingRule(simAws, [
      urlRewrite(
        String.raw`^\/api\/(v\d+)\/([^?]*)(\?.*)?$`,
        "/$2?version=$1$3",
      ),
    ]);

    // When a request the rule claims arrives.
    const event = await eventFor(simAws, `http://${dnsName}/api/v2/orders`);

    // Then the target sees the rewritten URL, with the group that matched
    // nothing left empty.
    assertIdentical(event.path, "/orders");
    assertIdentical(event.queryStringParameters["version"], "v2");
  });

  it("rewrites the host header a target is sent", async () => {
    // Given a rule turning a tenant's host name into an internal one, matched
    // without regard to case.
    const simAws = new SimAws();
    const { dnsName } = await transformingRule(simAws, [
      hostRewrite(String.raw`^(.*)\.EXAMPLE\.com$`, "$1.internal"),
    ]);

    // When a request for that host arrives.
    const response = await simElbV2Fetch(simAws, `http://${dnsName}/api/a`, {
      headers: { host: "shop.example.com" },
    });
    const event = (await response.json()) as SimElbV2Event;

    // Then the target is sent the internal name.
    assertIdentical(event.headers["host"], "shop.internal");
  });

  it("leaves a request the expression does not match as it was", async () => {
    // Given a rewrite of a path this request does not have.
    const simAws = new SimAws();
    const { dnsName } = await transformingRule(simAws, [
      urlRewrite("^/api/internal", "/"),
    ]);

    // When the rule claims the request.
    const event = await eventFor(simAws, `http://${dnsName}/api/orders?a=1`);

    // Then the target is sent what the client sent.
    assertIdentical(event.path, "/api/orders");
    assertIdentical(event.queryStringParameters["a"], "1");
  });

  it("answers 500 when a rewrite leaves no usable URL or host", async () => {
    // Given rewrites leaving a path with no slash, and a host with a space.
    const transforms = [
      urlRewrite("^/api/", ""),
      hostRewrite("^.*$", "not a host"),
    ];

    // When a request arrives, then the transform fails it.
    await Promise.all(
      transforms.map(async (transform) => {
        const simAws = new SimAws();
        const { dnsName } = await transformingRule(simAws, [transform]);
        const response = await simElbV2Fetch(simAws, `http://${dnsName}/api/a`);

        assertResponseStatus(response, 500, await describeResponse(response));
      }),
    );
  });

  it("changes a rule's transforms, and takes them off", async () => {
    // Given a rule with a transform.
    const simAws = new SimAws();
    const elbV2 = simAws.elbV2();
    const { ruleArn, dnsName } = await transformingRule(simAws, [
      urlRewrite("^/api", "/first"),
    ]);

    // When a modify names another, and a later one names neither.
    await elbV2.modifyRule({
      input: { RuleArn: ruleArn, Transforms: [urlRewrite("^/api", "/second")] },
    });
    const kept = await elbV2.modifyRule({
      input: {
        RuleArn: ruleArn,
        Conditions: [{ Field: "path-pattern", Values: ["/api/*"] }],
      },
    });

    // Then the second is in force and is reported back.
    const event = await eventFor(simAws, `http://${dnsName}/api/a`);
    assertIdentical(event.path, "/second/a");
    assertIdentical(
      kept.Rules?.[0]?.Transforms[0]?.UrlRewriteConfig?.Rewrites?.[0]?.Replace,
      "/second",
    );

    // And resetting them leaves the rule with none.
    const reset = await elbV2.modifyRule({
      input: { RuleArn: ruleArn, ResetTransforms: true },
    });
    assertArrayEmpty(reset.Rules?.[0]?.Transforms ?? []);

    const both = await assertThrowsErrorAsync(
      async () =>
        await elbV2.modifyRule({
          input: { RuleArn: ruleArn, ResetTransforms: true, Transforms: [] },
        }),
    );
    assertStringIncludes(both.message, "cannot both be specified");
  });

  it("refuses transforms ELB would not take", async () => {
    // Given transforms that are repeated, incomplete, unknown or too long.
    const refusals: readonly (readonly [
      readonly SimElbV2RuleTransformInput[],
      string,
    ])[] = [
      [[{ Type: "path-rewrite" }], "'path-rewrite' is not"],
      [[{}], "'' is not"],
      [[{ Type: "url-rewrite" }], "requires a rewrite"],
      [[urlRewrite("a", "b"), urlRewrite("c", "d")], "only have one"],
      [[urlRewrite("a", "b".repeat(1025))], "Replace of at most 1024"],
      [[urlRewrite("(?=a)", "b")], "lookaround"],
      [
        [
          {
            Type: "url-rewrite",
            UrlRewriteConfig: { Rewrites: [{ Replace: "b" }] },
          },
        ],
        "Regex of at most 1024",
      ],
    ];

    // When a rule is written with each, then it is refused.
    await Promise.all(
      refusals.map(async ([transforms, reason]) => {
        const error = await assertThrowsErrorAsync(
          async () => await transformingRule(new SimAws(), transforms),
        );

        assertInstanceOf(error, SimElbV2ValidationError);
        assertStringIncludes(error.message, reason);
      }),
    );
  });

  it("refuses several rewrites in one transform as unsimulated", async () => {
    // Given one transform listing two rewrites.
    const error = await assertThrowsErrorAsync(
      async () =>
        await transformingRule(new SimAws(), [
          {
            Type: "url-rewrite",
            UrlRewriteConfig: {
              Rewrites: [
                { Regex: "a", Replace: "b" },
                { Regex: "c", Replace: "d" },
              ],
            },
          },
        ]),
    );

    // Then it is refused by name.
    assertInstanceOf(error, SimElbV2UnsimulatedInputException);
  });

  it("keeps rewriting when a caller edits the transforms it was given", async () => {
    // Given a rule that takes the prefix off a path.
    const simAws = new SimAws();
    const { ruleArn, dnsName } = await transformingRule(simAws, [
      urlRewrite("^/api", ""),
    ]);

    // When a caller empties the list a description answered with.
    const described = await simAws
      .elbV2()
      .describeRules({ input: { RuleArns: [ruleArn] } });
    const transforms = described.Rules?.[0]?.Transforms;
    assertNonNullable(transforms, "the rule's transforms");
    (transforms as SimElbV2RuleTransformInput[]).length = 0;

    // Then requests are still rewritten.
    const response = await simElbV2Fetch(
      simAws,
      `http://${dnsName}/api/orders`,
    );
    const event = (await response.json()) as SimElbV2Event;
    assertIdentical(event.path, "/orders");
  });
});
