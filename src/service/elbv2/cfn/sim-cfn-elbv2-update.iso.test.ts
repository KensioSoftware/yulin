import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertResponseStatus,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertFalse,
  assertNotEqual,
  assertTrue,
  assertUndefined,
  describeResponse,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import { makeLambdaZipFileInput } from "../../lambda/function/code/lambda-zip-file-input.js";
import { simElbV2Fetch } from "../serve/sim-elbv2-fetch.js";
import { simElbV2TargetFunctionFactory } from "../target-group/sim-elbv2-target-function.factory.js";
import {
  deploySimCfnElbV2Shop,
  simCfnElbV2Answers,
  simCfnElbV2Identities,
  type SimCfnElbV2Properties,
  simElbV2BodyAt,
  updateSimCfnElbV2Shop,
} from "./sim-cfn-elbv2-shop-stack.fixture.js";
import { simCfnElbV2Output } from "./sim-cfn-elbv2.fixture.js";

describe("Updating a stack of ELBv2 Resources", () => {
  it("changes a listener and its rule where they are", async () => {
    // Given a deployed listener with a rule on it.
    const simAws = new SimAws();
    const stack = await deploySimCfnElbV2Shop(simAws);
    const before = simCfnElbV2Identities(stack);

    // When the listener moves port and answers differently, and the rule takes
    // another path and priority.
    await updateSimCfnElbV2Shop(simAws, {
      listener: {
        Port: 8080,
        DefaultActions: simCfnElbV2Answers("new default"),
      },
      rule: {
        Priority: 20,
        Conditions: [{ Field: "path-pattern", Values: ["/basket"] }],
        Actions: simCfnElbV2Answers("new rule"),
      },
    });

    // Then every ARN and the DNS name are the ones the stack had, and requests
    // are answered by the new configuration.
    assertArrayEquals(simCfnElbV2Identities(stack), before);
    const origin = `http://${simCfnElbV2Output(stack, "DnsName")}:8080`;
    assertIdentical(
      await simElbV2BodyAt(simAws, `${origin}/basket`),
      "new rule",
    );
    assertIdentical(
      await simElbV2BodyAt(simAws, `${origin}/orders`),
      "new default",
    );
    const rules = await simAws.elbV2().describeRules({
      input: { RuleArns: [simCfnElbV2Output(stack, "Rule")] },
    });
    assertIdentical(rules.Rules?.[0]?.Priority, "20");
  });

  it("replaces a load balancer whose scheme changes, and what names it", async () => {
    // Given a deployed load balancer.
    const simAws = new SimAws();
    const stack = await deploySimCfnElbV2Shop(simAws);
    const listener = simCfnElbV2Output(stack, "Listener");
    const alb = simCfnElbV2Output(stack, "Alb");
    const targets = simCfnElbV2Output(stack, "Targets");

    // When its scheme changes.
    await updateSimCfnElbV2Shop(simAws, { alb: { Scheme: "internal" } });

    // Then it and its listener are new, and the target group is the same one.
    assertNotEqual(simCfnElbV2Output(stack, "Alb"), alb);
    assertNotEqual(simCfnElbV2Output(stack, "Listener"), listener);
    assertIdentical(simCfnElbV2Output(stack, "Targets"), targets);
  });

  it("changes a load balancer's address type and back to the default", async () => {
    // Given a deployed load balancer.
    const simAws = new SimAws();
    const stack = await deploySimCfnElbV2Shop(simAws);
    const alb = simCfnElbV2Output(stack, "Alb");
    const addressType = async (): Promise<string | undefined> => {
      const { LoadBalancers: found } = await simAws
        .elbV2()
        .describeLoadBalancers({ input: { LoadBalancerArns: [alb] } });

      return found?.[0]?.IpAddressType;
    };

    // When its address type changes along with a property nothing acts on.
    await updateSimCfnElbV2Shop(simAws, {
      alb: { IpAddressType: "dualstack", Subnets: ["subnet-1"] },
    });

    // Then the same load balancer reports it, and the subnets are recorded.
    assertIdentical(await addressType(), "dualstack");
    assertArrayLength(stack.getResource("Alb")?.ignoredProperties ?? [], 1);

    // And leaving the property out puts the default back.
    await updateSimCfnElbV2Shop(simAws, {});
    assertIdentical(await addressType(), "ipv4");
  });

  it("changes a target group's settings and puts back the ones left out", async () => {
    // Given a deployed target group with a health check path and multi-value
    // headers.
    const simAws = new SimAws();
    const stack = await deploySimCfnElbV2Shop(simAws, {
      targets: {
        HealthCheckPath: "/health",
        TargetGroupAttributes: [
          { Key: "lambda.multi_value_headers.enabled", Value: "true" },
        ],
      },
    });
    const before = simCfnElbV2Identities(stack);
    const targetGroup = simAws
      .elbV2()
      .findTargetGroupByArn(simCfnElbV2Output(stack, "Targets"));
    assertNonNullable(targetGroup);

    // When a new template drops both and names another setting.
    await updateSimCfnElbV2Shop(simAws, {
      targets: { HealthCheckEnabled: true },
    });

    // Then the same target group has the new setting and the two defaults.
    const view = targetGroup.view([]);
    assertArrayEquals(simCfnElbV2Identities(stack), before);
    assertTrue(view.HealthCheckEnabled ?? false);
    assertUndefined(view.HealthCheckPath);
    assertFalse(
      targetGroup.attributes.isOn("lambda.multi_value_headers.enabled"),
    );
  });

  it("swaps the function a target group holds", async () => {
    // Given a target group holding one function, and another function.
    const simAws = new SimAws();
    const first = await simElbV2TargetFunctionFactory.make(
      { name: "first" },
      simAws.lambda(),
    );
    const second = await simElbV2TargetFunctionFactory.make(
      { name: "second" },
      simAws.lambda(),
    );
    const stack = await deploySimCfnElbV2Shop(simAws, {
      targets: { Targets: [{ Id: first }] },
    });
    const targetGroup = simAws
      .elbV2()
      .findTargetGroupByArn(simCfnElbV2Output(stack, "Targets"));
    assertNonNullable(targetGroup);

    // When the template names the other one.
    await updateSimCfnElbV2Shop(simAws, {
      targets: { Targets: [{ Id: second }] },
    });

    // Then the group holds that one alone, and none once the template drops
    // its targets.
    assertArrayEquals(
      targetGroup.registeredTargets.map(({ id }) => id),
      [second],
    );
    await updateSimCfnElbV2Shop(simAws, {});
    assertArrayEmpty(targetGroup.registeredTargets);
  });

  it("keeps the function a target group holds when the new one is refused", async () => {
    // Given a target group holding one function, and another function the load
    // balancer may not invoke.
    const simAws = new SimAws();
    const held = await simElbV2TargetFunctionFactory.make({}, simAws.lambda());
    const { FunctionArn: refused } = await simAws.lambda().createFunction({
      input: {
        FunctionName: "ungranted",
        Role: "arn:aws:iam::888888888888:role/checkout-role",
        Code: { ZipFile: makeLambdaZipFileInput(() => "ungranted") },
      },
    });
    const stack = await deploySimCfnElbV2Shop(simAws, {
      targets: { Targets: [{ Id: held }] },
    });
    const targetGroup = simAws
      .elbV2()
      .findTargetGroupByArn(simCfnElbV2Output(stack, "Targets"));
    assertNonNullable(targetGroup);
    assertNonNullable(refused);

    // When an update names that one.
    const error = await assertThrowsErrorAsync(async () => {
      await updateSimCfnElbV2Shop(simAws, {
        targets: { Targets: [{ Id: refused }] },
      });
    });

    // Then the update fails, and the group still holds the first.
    assertStringIncludes(error.message, "does not have permission to invoke");
    assertArrayEquals(
      targetGroup.registeredTargets.map(({ id }) => id),
      [held],
    );
  });

  it("replaces a rule that forwards to a target group the update adds", async () => {
    // Given a deployed rule.
    const simAws = new SimAws();
    const stack = await deploySimCfnElbV2Shop(simAws);

    // When a new template adds a target group and points the rule at it.
    await updateSimCfnElbV2Shop(simAws, {
      rule: {
        Actions: [{ Type: "forward", TargetGroupArn: { Ref: "Added" } }],
      },
      resources: {
        Added: {
          Type: "AWS::ElasticLoadBalancingV2::TargetGroup",
          Properties: { Name: "added-tg", TargetType: "lambda" },
        },
      },
    });

    // Then the rule forwards to it. The group is empty, which is a 503.
    const dnsName = simCfnElbV2Output(stack, "DnsName");
    const response = await simElbV2Fetch(simAws, `http://${dnsName}/orders`);
    assertResponseStatus(response, 503, await describeResponse(response));
  });

  it("changes a rule's transforms and takes off the ones left out", async () => {
    // Given a deployed rule that rewrites the path.
    const simAws = new SimAws();
    const rewritingTo = (Replace: string): SimCfnElbV2Properties => ({
      Transforms: [
        {
          Type: "url-rewrite",
          UrlRewriteConfig: { Rewrites: [{ Regex: "^/orders", Replace }] },
        },
      ],
    });
    const stack = await deploySimCfnElbV2Shop(simAws, {
      rule: rewritingTo("/v1"),
    });
    const before = simCfnElbV2Identities(stack);
    const replacement = async (): Promise<string | undefined> => {
      const { Rules: rules } = await simAws.elbV2().describeRules({
        input: { RuleArns: [simCfnElbV2Output(stack, "Rule")] },
      });

      return rules?.[0]?.Transforms[0]?.UrlRewriteConfig?.Rewrites?.[0]
        ?.Replace;
    };

    // When a new template changes the rewrite.
    await updateSimCfnElbV2Shop(simAws, { rule: rewritingTo("/v2") });

    // Then the same rule has the new one, and none once the template drops it.
    assertArrayEquals(simCfnElbV2Identities(stack), before);
    assertIdentical(await replacement(), "/v2");
    await updateSimCfnElbV2Shop(simAws, {});
    assertUndefined(await replacement());
  });

  it("fails an update that swaps the priorities of two rules", async () => {
    // Given two deployed rules.
    const simAws = new SimAws();
    const other = (priority: number): SimCfnElbV2Properties => ({
      Other: {
        Type: "AWS::ElasticLoadBalancingV2::ListenerRule",
        Properties: {
          ListenerArn: { Ref: "Listener" },
          Priority: priority,
          Conditions: [{ Field: "path-pattern", Values: ["/other"] }],
          Actions: simCfnElbV2Answers("other"),
        },
      },
    });
    await deploySimCfnElbV2Shop(simAws, { resources: other(20) });

    // When a new template swaps their priorities.
    const error = await assertThrowsErrorAsync(async () => {
      await updateSimCfnElbV2Shop(simAws, {
        rule: { Priority: 20 },
        resources: other(10),
      });
    });

    // Then the first to move finds the other still there, as it does on AWS.
    assertStringIncludes(error.message, "priorit");
  });
});
