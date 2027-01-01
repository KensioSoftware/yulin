import {
  CreateRuleCommand,
  ElasticLoadBalancingV2Client,
  ModifyRuleCommand,
  type RuleCondition,
} from "@aws-sdk/client-elastic-load-balancing-v2";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertIdentical,
  assertNonNullable,
  assertTrue,
} from "@kensio/smartass";
import { afterAll, beforeAll, describe, it } from "vitest";

import {
  servedListener,
  servedLoadBalancer,
  servedTargetGroup,
} from "../../../../../test/elbv2/served-elbv2-api.js";
import { servedUserCredentials } from "../../../../../test/serve/served-credentials.js";
import { SimAwsLocalServer } from "../../../../serve/index.js";
import { SimAws } from "../../../aws/sim-aws.js";

describe("Writing a deeply nested sim ELBv2 rule on an endpoint URL", () => {
  const simAws = new SimAws();
  const srv = new SimAwsLocalServer({ simAws });

  let client: ElasticLoadBalancingV2Client;

  beforeAll(async () => {
    await srv.listen();

    client = new ElasticLoadBalancingV2Client({
      region: simAws.defaultRegionName,
      endpoint: `http://localhost:${srv.port}`,
      credentials: await servedUserCredentials(simAws, "Operator"),
    });
  });

  afterAll(async () => {
    await srv.close();
  });

  it("carries every condition, stickiness and transforms both ways", async () => {
    // Given a listener, and a rule using what ELB nests deepest
    const listenerArn = await servedListener(
      client,
      await servedLoadBalancer(client, "deep-alb"),
      await servedTargetGroup(client, "deep-tg"),
    );
    const blueArn = await servedTargetGroup(client, "blue-tg");
    const greenArn = await servedTargetGroup(client, "green-tg");
    const conditions: RuleCondition[] = [
      {
        Field: "http-header",
        HttpHeaderConfig: { HttpHeaderName: "x-tier", RegexValues: ["^gold"] },
      },
      {
        Field: "http-request-method",
        HttpRequestMethodConfig: { Values: ["GET"] },
      },
      {
        Field: "query-string",
        QueryStringConfig: { Values: [{ Key: "version", Value: "v1" }] },
      },
      { Field: "source-ip", SourceIpConfig: { Values: ["192.0.2.0/24"] } },
      { Field: "path-pattern", RegexValues: ["^/api"] },
    ];

    // When it is written over the endpoint and described
    const created = await client.send(
      new CreateRuleCommand({
        ListenerArn: listenerArn,
        Priority: 5,
        Conditions: conditions,
        Actions: [
          {
            Type: "forward",
            ForwardConfig: {
              TargetGroups: [
                { TargetGroupArn: blueArn, Weight: 9 },
                { TargetGroupArn: greenArn, Weight: 1 },
              ],
              TargetGroupStickinessConfig: {
                Enabled: true,
                DurationSeconds: 60,
              },
            },
          },
        ],
        Transforms: [
          {
            Type: "url-rewrite",
            UrlRewriteConfig: {
              Rewrites: [{ Regex: "^/api", Replace: "/" }],
            },
          },
        ],
      }),
    );
    const rule = created.Rules?.[0];
    assertNonNullable(rule, "the rule");

    // Then all of it came back the way it went out
    assertArrayEquals(rule.Conditions ?? [], conditions);
    const forward = rule.Actions?.[0]?.ForwardConfig;
    assertIdentical(forward?.TargetGroups?.[0]?.Weight, 9);
    assertIdentical(forward.TargetGroupStickinessConfig?.DurationSeconds, 60);
    assertTrue(forward.TargetGroupStickinessConfig.Enabled ?? false);
    assertIdentical(
      rule.Transforms?.[0]?.UrlRewriteConfig?.Rewrites?.[0]?.Regex,
      "^/api",
    );

    // And the transforms can be taken off again
    const reset = await client.send(
      new ModifyRuleCommand({ RuleArn: rule.RuleArn, ResetTransforms: true }),
    );
    const resetRule = reset.Rules?.[0];
    assertNonNullable(resetRule, "the reset rule");
    assertArrayEmpty(resetRule.Transforms ?? []);
  });
});
