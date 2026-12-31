import {
  assertIdentical,
  assertNonNullable,
  assertResponseStatus,
  assertTrue,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import { simElbV2Fetch } from "../serve/sim-elbv2-fetch.js";
import { simCfnElbV2Output } from "./sim-cfn-elbv2.fixture.js";

describe("Weighted forwarding, conditions and transforms in a template", () => {
  const targetGroup = {
    Type: "AWS::ElasticLoadBalancingV2::TargetGroup",
    Properties: { TargetType: "lambda" },
  };

  it("reads a rule whose numbers come from Parameters as strings", async () => {
    // Given a rule sharing requests by a weight taken from a Parameter, with
    // stickiness, transforms and a header condition.
    const simAws = new SimAws();
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "shop-stack",
      template: {
        Parameters: {
          CanaryWeight: { Type: "Number", Default: "10" },
          Sticky: { Type: "String", Default: "true" },
        },
        Resources: {
          ShopAlb: {
            Type: "AWS::ElasticLoadBalancingV2::LoadBalancer",
            Properties: { Name: "shop-alb" },
          },
          Blue: targetGroup,
          Green: targetGroup,
          HttpListener: {
            Type: "AWS::ElasticLoadBalancingV2::Listener",
            Properties: {
              LoadBalancerArn: { Ref: "ShopAlb" },
              Protocol: "HTTP",
              Port: 80,
              DefaultActions: [
                {
                  Type: "fixed-response",
                  FixedResponseConfig: { StatusCode: 404 },
                },
              ],
            },
          },
          CanaryRule: {
            Type: "AWS::ElasticLoadBalancingV2::ListenerRule",
            Properties: {
              ListenerArn: { Ref: "HttpListener" },
              Priority: 10,
              Conditions: [
                {
                  Field: "http-header",
                  HttpHeaderConfig: {
                    HttpHeaderName: "x-tier",
                    Values: ["gold"],
                  },
                },
              ],
              Actions: [
                {
                  Type: "forward",
                  Order: "1",
                  ForwardConfig: {
                    TargetGroups: [
                      { TargetGroupArn: { Ref: "Blue" }, Weight: 90 },
                      {
                        TargetGroupArn: { Ref: "Green" },
                        Weight: { Ref: "CanaryWeight" },
                      },
                    ],
                    TargetGroupStickinessConfig: {
                      Enabled: { Ref: "Sticky" },
                      DurationSeconds: "3600",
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
            },
          },
        },
        Outputs: {
          RuleArn: { Value: { Ref: "CanaryRule" } },
          DnsName: { Value: { "Fn::GetAtt": ["ShopAlb", "DNSName"] } },
        },
      },
    });

    // When the rule is described.
    const described = await simAws.elbV2().describeRules({
      input: { RuleArns: [simCfnElbV2Output(stack, "RuleArn")] },
    });
    const rule = described.Rules?.[0];
    assertNonNullable(rule, "the rule");

    // Then its weights and stickiness are the numbers and boolean ELB takes.
    const forward = rule.Actions[0]?.ForwardConfig;
    assertIdentical(forward?.TargetGroups?.[1]?.Weight, 10);
    assertTrue(forward.TargetGroupStickinessConfig?.Enabled ?? false);
    assertIdentical(forward.TargetGroupStickinessConfig?.DurationSeconds, 3600);
    assertIdentical(rule.Transforms[0]?.Type, "url-rewrite");

    // And the listener answers with the status a template wrote as a number.
    const response = await simElbV2Fetch(
      simAws,
      `http://${simCfnElbV2Output(stack, "DnsName")}/`,
    );
    assertResponseStatus(response, 404, await describeResponse(response));

    await simAws.backgroundTasksComplete();
  });
});
