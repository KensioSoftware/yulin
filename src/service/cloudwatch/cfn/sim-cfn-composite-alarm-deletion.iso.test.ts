import { DeleteStackCommand } from "@aws-sdk/client-cloudformation";
import { PutCompositeAlarmCommand } from "@aws-sdk/client-cloudwatch";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../cloudformation/stack/sim-cfn-deployed-stack.type.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";

const metricAlarm = {
  Type: "AWS::CloudWatch::Alarm",
  Properties: {
    AlarmName: "OrdersFailing",
    Namespace: "Orders",
    MetricName: "Failed",
    Statistic: "Sum",
    Period: 60,
    EvaluationPeriods: 1,
    Threshold: 5,
    ComparisonOperator: "GreaterThanThreshold",
  },
};

function composite(
  AlarmName: string,
  AlarmRule: SimCfnTemplateValueRecord | string,
  attributes: SimCfnTemplateValueRecord = {},
): SimCfnTemplateValueRecord {
  return {
    Type: "AWS::CloudWatch::CompositeAlarm",
    Properties: { AlarmName, AlarmRule },
    ...attributes,
  };
}

async function deploy(
  simAws: SimAws,
  composites: Record<string, SimCfnTemplateValueRecord>,
): Promise<SimCfnDeployedStack> {
  return await simAws.cloudFormation().deployTemplate({
    stackName: "orders",
    template: { Resources: { Failing: metricAlarm, ...composites } },
  });
}

async function deleteStack(simAws: SimAws): Promise<void> {
  await simAws
    .cloudFormation()
    .deleteStack(new DeleteStackCommand({ StackName: "orders" }));
  await simAws.backgroundTasksComplete();
}

describe("AWS::CloudWatch::CompositeAlarm deletion", () => {
  it("goes before an alarm its rule names as text", async () => {
    // Given a stack whose rules give CloudFormation no Ref to order by.
    const simAws = new SimAws();
    const stack = await deploy(simAws, {
      Checkout: composite("Checkout", 'ALARM("OrdersFailing")'),
      Shop: composite("Shop", 'ALARM("Checkout")'),
    });

    // When the stack is deleted.
    await deleteStack(simAws);

    // Then every alarm has gone.
    assertIdentical(stack.status, "DELETE_COMPLETE");
    assertArrayEmpty(simAws.cloudWatch().allAlarms());
    assertUndefined(simAws.cloudWatch().findCompositeAlarm("Checkout"));
    assertUndefined(simAws.cloudWatch().findCompositeAlarm("Shop"));
  });

  it("goes before that alarm while another Resource refers to it", async () => {
    // Given a composite alarm that waits for the one with a Ref to it, while
    // the metric alarm it names as text waits for nothing.
    const simAws = new SimAws();
    const stack = await deploy(simAws, {
      Checkout: composite("Checkout", 'ALARM("OrdersFailing")'),
      Shop: composite("Shop", {
        "Fn::Join": ["", ['ALARM("', { Ref: "Checkout" }, '")']],
      }),
    });

    // When the stack is deleted.
    await deleteStack(simAws);

    // Then every alarm has gone.
    assertIdentical(stack.status, "DELETE_COMPLETE");
    assertArrayEmpty(simAws.cloudWatch().allAlarms());
    assertUndefined(simAws.cloudWatch().findCompositeAlarm("Checkout"));
    assertUndefined(simAws.cloudWatch().findCompositeAlarm("Shop"));
  });

  it("leaves a retained composite alarm, and the alarm it names", async () => {
    // Given a composite alarm its stack has to keep.
    const simAws = new SimAws();
    const stack = await deploy(simAws, {
      Checkout: composite("Checkout", 'ALARM("OrdersFailing")', {
        DeletionPolicy: "Retain",
      }),
    });

    // When the stack is deleted.
    await deleteStack(simAws);

    // Then CloudWatch keeps the alarm the composite alarm still names.
    assertIdentical(stack.status, "DELETE_FAILED");
    assertArrayLength(simAws.cloudWatch().allAlarms(), 1);
    assertIdentical(
      simAws.cloudWatch().findCompositeAlarm("Checkout")?.name,
      "Checkout",
    );
  });

  it("fails to delete composite alarms that name each other", async () => {
    // Given two composite alarms in a cycle, made after the deployment.
    const simAws = new SimAws();
    const stack = await deploy(simAws, {
      Checkout: composite("Checkout", 'ALARM("OrdersFailing")'),
      Shop: composite("Shop", 'ALARM("Checkout")'),
    });

    await simAws.cloudWatch().putCompositeAlarm(
      new PutCompositeAlarmCommand({
        AlarmName: "Checkout",
        AlarmRule: 'ALARM("Shop")',
      }),
    );

    // When the stack is deleted.
    await deleteStack(simAws);

    // Then the deletion fails, and both are still there.
    assertIdentical(stack.status, "DELETE_FAILED");
    assertIdentical(
      simAws.cloudWatch().findCompositeAlarm("Checkout")?.name,
      "Checkout",
    );
    assertIdentical(
      simAws.cloudWatch().findCompositeAlarm("Shop")?.name,
      "Shop",
    );
  });
});
