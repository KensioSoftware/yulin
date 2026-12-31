import {
  DescribeTargetHealthCommand,
  RegisterTargetsCommand,
} from "@aws-sdk/client-elastic-load-balancing-v2";
import { RemovePermissionCommand } from "@aws-sdk/client-lambda";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimElbV2AccessDeniedException,
  SimElbV2InvalidTargetException,
  SimElbV2TooManyTargetsException,
} from "../../error/sim-elbv2.error.js";
import {
  createFixtureLambdaTargetGroup,
  fixtureFunctionArn,
} from "../../sim-elbv2.fixture.js";
import { SimElbV2 } from "../../sim-elbv2.js";
import { simElbV2TargetFunctionFactory } from "../../target-group/sim-elbv2-target-function.factory.js";

describe("Registering a function with ELBv2 RegisterTargetsCommand", () => {
  it("registers one function in a lambda target group", async () => {
    // Given a lambda target group, and a function that lets a load balancer
    // invoke it.
    const simAws = new SimAws();
    const elbV2 = simAws.elbV2();
    const targetGroupArn = await createFixtureLambdaTargetGroup(elbV2);
    const functionArn = await simElbV2TargetFunctionFactory.make(
      {},
      simAws.lambda(),
    );

    // When the function is registered.
    await elbV2.registerTargets(
      new RegisterTargetsCommand({
        TargetGroupArn: targetGroupArn,
        Targets: [{ Id: functionArn }],
      }),
    );

    // Then the function is the group's one target, reported as healthy.
    const output = await elbV2.describeTargetHealth(
      new DescribeTargetHealthCommand({ TargetGroupArn: targetGroupArn }),
    );
    assertArrayLength(output.TargetHealthDescriptions, 1);
    const [described] = output.TargetHealthDescriptions;
    assertIdentical(described.Target.Id, functionArn);
    assertIdentical(described.TargetHealth.State, "healthy");
  });

  it("refuses a second function in a lambda target group", async () => {
    // Given a lambda target group holding a function, and another function.
    const simAws = new SimAws();
    const elbV2 = simAws.elbV2();
    const targetGroupArn = await createFixtureLambdaTargetGroup(elbV2);
    const functionArn = await simElbV2TargetFunctionFactory.make(
      {},
      simAws.lambda(),
    );
    const otherArn = await simElbV2TargetFunctionFactory.make(
      { name: "other" },
      simAws.lambda(),
    );
    await elbV2.registerTargets(
      new RegisterTargetsCommand({
        TargetGroupArn: targetGroupArn,
        Targets: [{ Id: functionArn }],
      }),
    );

    // When the other is registered.
    const error = await assertThrowsErrorAsync(async () => {
      await elbV2.registerTargets(
        new RegisterTargetsCommand({
          TargetGroupArn: targetGroupArn,
          Targets: [{ Id: otherArn }],
        }),
      );
    });

    // Then it is refused, as real ELB takes exactly one.
    assertInstanceOf(error, SimElbV2TooManyTargetsException);
    assertStringIncludes(error.message, "it holds at most 1");
  });

  it("refuses a function outside the target group's account and region", async () => {
    // Given a target group, and functions elsewhere that would be admitted if
    // they were in its own scope.
    const simAws = new SimAws();
    const elbV2 = simAws.elbV2();
    const targetGroupArn = await createFixtureLambdaTargetGroup(elbV2);
    const elsewhere = await Promise.all([
      simElbV2TargetFunctionFactory.make(
        {},
        simAws.region("eu-west-1").lambda(),
      ),
      simElbV2TargetFunctionFactory.make(
        {},
        simAws.account("222222222222").lambda(),
      ),
    ]);

    // When each is registered, and a function that was never created.
    const errors = await Promise.all(
      [
        ...elsewhere,
        "arn:aws:lambda:us-east-1:888888888888:function:missing",
      ].map(
        async (id) =>
          await assertThrowsErrorAsync(async () => {
            await elbV2.registerTargets(
              new RegisterTargetsCommand({
                TargetGroupArn: targetGroupArn,
                Targets: [{ Id: id }],
              }),
            );
          }),
      ),
    );

    // Then all three are refused as targets.
    for (const error of errors) {
      assertInstanceOf(error, SimElbV2InvalidTargetException);
      assertIdentical(error.name, "InvalidTargetException");
      assertStringIncludes(error.message, "names no Lambda function");
    }
  });

  it("refuses a function that grants the load balancer nothing", async () => {
    // Given a function whose grant has been taken away.
    const simAws = new SimAws();
    const elbV2 = simAws.elbV2();
    const targetGroupArn = await createFixtureLambdaTargetGroup(elbV2);
    const functionArn = await simElbV2TargetFunctionFactory.make(
      {},
      simAws.lambda(),
    );
    await simAws.lambda().removePermission(
      new RemovePermissionCommand({
        FunctionName: "checkout",
        StatementId: "elb-invoke",
      }),
    );

    // When it is registered.
    const error = await assertThrowsErrorAsync(async () => {
      await elbV2.registerTargets(
        new RegisterTargetsCommand({
          TargetGroupArn: targetGroupArn,
          Targets: [{ Id: functionArn }],
        }),
      );
    });

    // Then it is refused, and the group is still empty.
    assertInstanceOf(error, SimElbV2AccessDeniedException);
    assertStringIncludes(error.message, "does not have permission to invoke");
    const output = await elbV2.describeTargetHealth(
      new DescribeTargetHealthCommand({ TargetGroupArn: targetGroupArn }),
    );
    assertArrayEmpty(output.TargetHealthDescriptions);
  });

  it("takes any function ARN where there is no simulated Lambda", async () => {
    // Given simulated ELBv2 built on its own.
    const elbV2 = new SimElbV2();
    const targetGroupArn = await createFixtureLambdaTargetGroup(elbV2);

    // When a function is registered.
    await elbV2.registerTargets(
      new RegisterTargetsCommand({
        TargetGroupArn: targetGroupArn,
        Targets: [{ Id: fixtureFunctionArn }],
      }),
    );

    // Then there was nothing to check it against.
    assertArrayLength(
      elbV2.findTargetGroupByArn(targetGroupArn)?.registeredTargets ?? [],
      1,
    );
  });
});
