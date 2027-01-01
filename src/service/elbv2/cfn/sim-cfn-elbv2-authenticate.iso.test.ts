import {
  assertArrayEquals,
  assertIdentical,
  assertStringIncludes,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import {
  deploySimCfnElbV2Shop,
  simCfnElbV2Answers,
  simElbV2BodyAt,
  updateSimCfnElbV2Shop,
} from "./sim-cfn-elbv2-shop-stack.fixture.js";
import { simCfnElbV2Output } from "./sim-cfn-elbv2.fixture.js";

describe("An ELBv2 Resource with an authenticate action", () => {
  it("skips a listener or a rule that authenticates", async () => {
    // Given a stack whose rule signs a user in before it forwards.
    const simAws = new SimAws();
    const authenticates = {
      Actions: [
        { Type: "authenticate-cognito", Order: 1 },
        {
          Type: "forward",
          Order: 2,
          TargetGroupArn: { Ref: "Targets" },
        },
      ],
    };
    const resources = {
      SignedIn: {
        Type: "AWS::ElasticLoadBalancingV2::ListenerRule",
        Properties: {
          ListenerArn: { Ref: "Listener" },
          Priority: 5,
          Conditions: [{ Field: "path-pattern", Values: ["/account"] }],
          ...authenticates,
        },
      },
      SignedInListener: {
        Type: "AWS::ElasticLoadBalancingV2::Listener",
        Properties: {
          LoadBalancerArn: { Ref: "Alb" },
          Protocol: "HTTP",
          Port: 8080,
          DefaultActions: authenticates.Actions,
        },
      },
    };

    // When it is deployed.
    const stack = await deploySimCfnElbV2Shop(simAws, { resources });

    // Then both are skipped by name and the rest of the stack answers.
    assertArrayEquals(
      stack.skippedResources.map(({ skippedReason }) => skippedReason),
      [
        "Unsupported sim ELBv2 CloudFormation Resource ListenerRule with an authenticate-cognito action",
        "Unsupported sim ELBv2 CloudFormation Resource Listener with an authenticate-cognito action",
      ],
    );
    const dnsName = simCfnElbV2Output(stack, "DnsName");
    assertIdentical(
      await simElbV2BodyAt(simAws, `http://${dnsName}/orders`),
      "rule",
    );

    // And an update taking the authentication off creates the rule.
    await updateSimCfnElbV2Shop(simAws, {
      resources: {
        SignedIn: {
          ...resources.SignedIn,
          Properties: {
            ...resources.SignedIn.Properties,
            Actions: simCfnElbV2Answers("account"),
          },
        },
      },
    });
    assertIdentical(
      await simElbV2BodyAt(simAws, `http://${dnsName}/account`),
      "account",
    );

    // And one putting it back on takes the rule away again.
    await updateSimCfnElbV2Shop(simAws, {
      resources: { SignedIn: resources.SignedIn },
    });
    assertIdentical(
      await simElbV2BodyAt(simAws, `http://${dnsName}/account`),
      "default",
    );
  });

  it("keeps a rule that only depends on a skipped listener", async () => {
    // Given a rule on the shop's own listener, with a DependsOn naming another
    // listener that signs a user in.
    const simAws = new SimAws();

    // When it is deployed.
    const stack = await deploySimCfnElbV2Shop(simAws, {
      resources: {
        SignedInListener: {
          Type: "AWS::ElasticLoadBalancingV2::Listener",
          Properties: {
            LoadBalancerArn: { Ref: "Alb" },
            Protocol: "HTTP",
            Port: 8080,
            DefaultActions: [{ Type: "authenticate-oidc" }],
          },
        },
        Help: {
          Type: "AWS::ElasticLoadBalancingV2::ListenerRule",
          DependsOn: "SignedInListener",
          Properties: {
            ListenerArn: { Ref: "Listener" },
            Priority: 5,
            Conditions: [{ Field: "path-pattern", Values: ["/help"] }],
            Actions: simCfnElbV2Answers("help"),
          },
        },
      },
    });

    // Then the listener alone is skipped, and the rule answers.
    assertArrayEquals(
      stack.skippedResources.map(({ logicalId }) => logicalId),
      ["SignedInListener"],
    );
    assertIdentical(
      await simElbV2BodyAt(
        simAws,
        `http://${simCfnElbV2Output(stack, "DnsName")}/help`,
      ),
      "help",
    );
  });

  it("takes the rules of a skipped listener with it", async () => {
    // Given a stack whose one listener signs a user in.
    const simAws = new SimAws();

    // When it is deployed.
    const stack = await deploySimCfnElbV2Shop(simAws, {
      listener: { DefaultActions: [{ Type: "authenticate-oidc" }] },
    });

    // Then the rule naming it is skipped too, and the rest is there.
    assertArrayEquals(
      stack.skippedResources.map(({ logicalId }) => logicalId),
      ["Listener", "Rule"],
    );
    assertStringIncludes(
      stack.skippedResources[0]?.skippedReason ?? "",
      "authenticate-oidc",
    );
    assertStringIncludes(simCfnElbV2Output(stack, "Alb"), "app/shop-alb");
  });
});
