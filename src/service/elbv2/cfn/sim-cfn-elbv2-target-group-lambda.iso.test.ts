import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import { makeLambdaZipFileInput } from "../../lambda/function/code/lambda-zip-file-input.js";
import { simElbV2TargetFunctionFactory } from "../target-group/sim-elbv2-target-function.factory.js";
import { simCfnElbV2Output } from "./sim-cfn-elbv2.fixture.js";

/**
 * A template declaring one target group.
 */
function targetGroupTemplate(properties: SimCfnTemplateValueRecord): {
  Resources: SimCfnTemplateValueRecord;
  Outputs: SimCfnTemplateValueRecord;
} {
  return {
    Resources: {
      Targets: {
        Type: "AWS::ElasticLoadBalancingV2::TargetGroup",
        Properties: { Name: "checkout-tg", ...properties },
      },
    },
    Outputs: { Arn: { Value: { Ref: "Targets" } } },
  };
}

describe("What an AWS::ElasticLoadBalancingV2::TargetGroup is created with", () => {
  it("sets the attributes the template declares", async () => {
    // Given a template turning multi-value headers on with a boolean, and
    // naming an attribute this simulation has never heard of.
    const simAws = new SimAws();

    // When it is deployed.
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "shop-stack",
      template: targetGroupTemplate({
        TargetType: "lambda",
        TargetGroupAttributes: [
          { Key: "lambda.multi_value_headers.enabled", Value: true },
          { Key: "lambda.invented_later.enabled", Value: "true" },
        ],
      }),
    });
    await stack.waitForDeployComplete();

    // Then the first is on, and the second is recorded without failing.
    const resource = stack.getResource("Targets");
    assertNonNullable(resource);
    const targetGroup = simAws
      .elbV2()
      .findTargetGroupByArn(simCfnElbV2Output(stack, "Arn"));
    assertNonNullable(targetGroup);
    assertTrue(
      targetGroup.attributes.isOn("lambda.multi_value_headers.enabled"),
    );
    assertArrayLength(resource.ignoredProperties, 1);
    assertIdentical(
      resource.ignoredProperties[0].path,
      "TargetGroupAttributes.lambda.invented_later.enabled",
    );

    await simAws.backgroundTasksComplete();
  });

  it("fails on an attribute the target type does not have", async () => {
    // Given a lambda target group declaring a deregistration delay, which real
    // ELB does not support on one.
    const simAws = new SimAws();

    // When it is deployed.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.cloudFormation().deployTemplate({
          stackName: "shop-stack",
          template: targetGroupTemplate({
            TargetType: "lambda",
            TargetGroupAttributes: [
              { Key: "deregistration_delay.timeout_seconds", Value: 30 },
            ],
          }),
        }),
    );

    // Then the deployment fails, as it would on AWS.
    assertStringIncludes(error.message, "is not supported on target groups");

    // And no group is left holding the name a corrected template would use.
    const { TargetGroups: left } = await simAws
      .elbV2()
      .describeTargetGroups({ input: {} });
    assertArrayEmpty(left ?? []);

    await simAws.backgroundTasksComplete();
  });

  it("refuses attributes of the wrong shape", async () => {
    // Given attributes whose Key is a number and whose Value is a list.
    const simAws = new SimAws();
    const malformed = [
      { Key: 1, Value: "1" },
      { Key: "stickiness.enabled", Value: [] },
    ];

    // When each is deployed.
    const errors = await Promise.all(
      malformed.map(
        async (attribute, index) =>
          await assertThrowsErrorAsync(
            async () =>
              await simAws.cloudFormation().deployTemplate({
                stackName: `shop-stack-${String(index)}`,
                template: targetGroupTemplate({
                  Name: `checkout-tg-${String(index)}`,
                  TargetType: "lambda",
                  TargetGroupAttributes: [attribute],
                }),
              }),
          ),
      ),
    );

    // Then the refusal names the entry.
    assertStringIncludes(
      errors.map(({ message }) => message).join("\n"),
      "TargetGroupAttributes entry 0 Key is a string",
    );
    assertStringIncludes(
      errors.map(({ message }) => message).join("\n"),
      "TargetGroupAttributes entry 0 Value is a string",
    );

    await simAws.backgroundTasksComplete();
  });

  it("leaves the group empty when its function is not here", async () => {
    // Given a template registering a function something else deployed.
    const simAws = new SimAws();

    // When it is deployed.
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "shop-stack",
      template: targetGroupTemplate({
        TargetType: "lambda",
        Targets: [
          { Id: "arn:aws:lambda:us-east-1:888888888888:function:elsewhere" },
        ],
      }),
    });
    await stack.waitForDeployComplete();

    // Then the stack deploys, and the record says what is missing.
    const resource = stack.getResource("Targets");
    assertNonNullable(resource);
    assertArrayLength(resource.ignoredProperties, 1);
    assertIdentical(resource.ignoredProperties[0].path, "Targets");
    assertStringIncludes(
      resource.ignoredProperties[0].reason,
      "names no Lambda function",
    );
    assertArrayEmpty(
      simAws.elbV2().findTargetGroupByArn(simCfnElbV2Output(stack, "Arn"))
        ?.registeredTargets ?? ["missing"],
    );

    await simAws.backgroundTasksComplete();
  });

  it("fails when the function does not grant the invoke action yet", async () => {
    // Given a function with no resource policy.
    const simAws = new SimAws();
    const { FunctionArn: functionArn } = await simAws.lambda().createFunction({
      input: {
        FunctionName: "checkout",
        Role: "arn:aws:iam::888888888888:role/checkout-role",
        Code: { ZipFile: makeLambdaZipFileInput(() => "checkout") },
      },
    });
    assertNonNullable(functionArn);

    // When a target group registering it is deployed.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.cloudFormation().deployTemplate({
          stackName: "shop-stack",
          template: targetGroupTemplate({
            TargetType: "lambda",
            Targets: [{ Id: functionArn }],
          }),
        }),
    );

    // Then the deployment fails, as it does on AWS when the permission is
    // missing or the target group does not depend on it.
    assertStringIncludes(
      error.message,
      "elasticloadbalancing principal does not have permission to invoke",
    );

    await simAws.backgroundTasksComplete();
  });

  it("registers a function that grants the invoke action", async () => {
    // Given a function that grants it.
    const simAws = new SimAws();
    const functionArn = await simElbV2TargetFunctionFactory.make(
      {},
      simAws.lambda(),
    );

    // When a target group registering it is deployed.
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "shop-stack",
      template: targetGroupTemplate({
        TargetType: "lambda",
        Targets: [{ Id: functionArn }],
      }),
    });
    await stack.waitForDeployComplete();

    // Then nothing is recorded as left out.
    assertArrayEmpty(stack.getResource("Targets")?.ignoredProperties ?? [""]);

    await simAws.backgroundTasksComplete();
  });
});
