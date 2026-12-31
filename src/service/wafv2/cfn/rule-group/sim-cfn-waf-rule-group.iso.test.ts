import { DeleteStackCommand } from "@aws-sdk/client-cloudformation";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertIdentical,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTypeString,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { simWafBlockAdmin } from "../../../../../test/wafv2/best-effort-fixture.js";
import { SimAws } from "../../../aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../../cloudformation/stack/sim-cfn-deployed-stack.type.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import { simWafVisibilityConfig } from "../../web-acl/sim-waf-rule.factory.js";

/** A rule on an IP set that lives in another stack. */
const outsideRule = {
  Name: "outside",
  Priority: 5,
  Action: { Block: {} },
  Statement: {
    IPSetReferenceStatement: {
      Arn: "arn:aws:wafv2:us-east-1:888888888888:regional/ipset/shared/1",
    },
  },
  VisibilityConfig: simWafVisibilityConfig,
};

/** Deploy a web ACL running a rule group beside it. */
async function deploy(
  simAws: SimAws,
  group: SimCfnTemplateValueRecord = {},
): Promise<SimCfnDeployedStack> {
  const stack = await simAws.cloudFormation().deployTemplate({
    stackName: "group",
    template: {
      Resources: {
        Shared: {
          Type: "AWS::WAFv2::RuleGroup",
          Properties: {
            Name: "shared",
            Scope: "REGIONAL",
            Capacity: "10",
            VisibilityConfig: simWafVisibilityConfig,
            Rules: [simWafBlockAdmin, outsideRule],
            Tags: [{ Key: "Team", Value: "orders" }],
            ...group,
          },
        },
        Acl: {
          Type: "AWS::WAFv2::WebACL",
          Properties: {
            Scope: "REGIONAL",
            DefaultAction: { Allow: {} },
            VisibilityConfig: simWafVisibilityConfig,
            Rules: [
              {
                Name: "run-group",
                Priority: 0,
                OverrideAction: { None: {} },
                Statement: {
                  RuleGroupReferenceStatement: {
                    Arn: { "Fn::GetAtt": ["Shared", "Arn"] },
                  },
                },
                VisibilityConfig: simWafVisibilityConfig,
              },
            ],
          },
        },
      },
      Outputs: {
        Ref: { Value: { Ref: "Shared" } },
        Arn: { Value: { "Fn::GetAtt": ["Shared", "Arn"] } },
        Id: { Value: { "Fn::GetAtt": ["Shared", "Id"] } },
        Labels: { Value: { "Fn::GetAtt": ["Shared", "LabelNamespace"] } },
        AclArn: { Value: { "Fn::GetAtt": ["Acl", "Arn"] } },
      },
    },
  });
  await stack.waitForDeployComplete();

  return stack;
}

function outputOf(stack: SimCfnDeployedStack, name: string): string {
  const value = stack.outputs.get(name)?.value;

  assertTypeString(value);

  return value;
}

describe("AWS::WAFv2::RuleGroup", () => {
  it("deploys a rule group a web ACL beside it runs", async () => {
    // Given a stack holding both.
    const simAws = new SimAws();
    const stack = await deploy(simAws);
    const output = (name: string): string => outputOf(stack, name);

    // When a request reaches the path its evaluated rule blocks.
    const decision = simAws.wafV2().evaluateRequest({
      webAclArn: output("AclArn"),
      request: new Request("https://example.test/admin"),
    });

    // Then the group blocked it. The rule on a set outside the stack is held
    // and recorded, on the group and on the web ACL running it.
    const group = simAws.wafV2().findRuleGroupByArn(output("Arn"));

    assertIdentical(decision.action, "BLOCK");
    assertArrayEmpty(stack.skippedResources);
    assertArrayEquals(
      stack.ignoredProperties.map(
        ({ logicalId, path }) => `${logicalId} ${path}`,
      ),
      ["Shared Rules.outside", "Acl Rules.run-group.outside"],
    );

    // And the group answers Ref and its attributes.
    assertNonNullable(group);
    assertIdentical(group.capacity, 10);
    assertIdentical(output("Ref"), `shared|${group.id}|REGIONAL`);
    assertIdentical(output("Id"), group.id);
    assertIdentical(output("Labels"), group.labelNamespace);
  });

  it("deletes the group with its stack", async () => {
    // Given the deployed stack.
    const simAws = new SimAws();
    const stack = await deploy(simAws);
    const arn = outputOf(stack, "Arn");

    // When it is deleted.
    await simAws
      .cloudFormation()
      .deleteStack(new DeleteStackCommand({ StackName: "group" }));
    await simAws.backgroundTasksComplete();

    // Then the web ACL went first and the group after it.
    assertUndefined(simAws.wafV2().findRuleGroupByArn(arn));
  });

  it("fails on a group with no capacity", async () => {
    // When a template leaves out what AWS requires.
    const error = await assertThrowsErrorAsync(async () =>
      deploy(new SimAws(), { Capacity: 0 }),
    );

    // Then the refusal names the Resource.
    assertStringIncludes(
      error.message,
      "Invalid AWS::WAFv2::RuleGroup Resource Shared",
    );
  });
});
