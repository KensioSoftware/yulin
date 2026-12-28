import { assertStringIncludes, assertThrowsErrorAsync } from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";

/**
 * An alarm that fires on one breaching minute, for a refusal to be added to.
 */
const failingOrders: SimCfnTemplateValueRecord = {
  AlarmName: "OrdersFailing",
  Namespace: "Orders",
  MetricName: "Failed",
  Statistic: "Sum",
  Period: 60,
  EvaluationPeriods: 1,
  Threshold: 5,
  ComparisonOperator: "GreaterThanThreshold",
};

/**
 * Deploy one AWS::CloudWatch::Alarm and hand back whatever the deployment
 * failed with.
 *
 * These are templates a real deploy would refuse. The ones a real deploy takes
 * and this simulation cannot evaluate are skipped instead.
 */
async function refusalFor(
  properties: SimCfnTemplateValueRecord,
): Promise<Error> {
  return await assertThrowsErrorAsync(async () => {
    await new SimAws().cloudFormation().deployTemplate({
      stackName: "orders",
      template: {
        Resources: {
          OrdersAlarm: {
            Type: "AWS::CloudWatch::Alarm",
            Properties: { ...failingOrders, ...properties },
          },
        },
      },
    });
  });
}

describe("AWS::CloudWatch::Alarm validation", () => {
  it("refuses a period real CloudWatch would refuse", async () => {
    // Given a template asking for a period between two whole minutes.
    const error = await refusalFor({ Period: 90 });

    // Then the deploy fails here rather than on a real one later.
    assertStringIncludes(error.message, "The parameter Period must be");
  });

  it("refuses properties whose types the template got wrong", async () => {
    // Given templates giving properties values of the wrong shape, including a
    // Parameter that arrived empty, which is nothing rather than nought.
    const name = await refusalFor({ AlarmName: { Ref: "Nothing" } });
    const period = await refusalFor({ Period: "often" });
    const blank = await refusalFor({ Threshold: "  " });
    const enabled = await refusalFor({ ActionsEnabled: "sometimes" });
    const actions = await refusalFor({ AlarmActions: "one-topic" });
    const action = await refusalFor({ AlarmActions: [{ Ref: "Nothing" }] });

    // Then each says which property was wrong, naming the Resource it is on,
    // rather than deploying an alarm configured as something else.
    assertStringIncludes(name.message, "Resource OrdersAlarm");
    assertStringIncludes(name.message, "AlarmName must be a string");
    assertStringIncludes(period.message, "Period must be a number");
    assertStringIncludes(blank.message, "Threshold must be a number");
    assertStringIncludes(enabled.message, "ActionsEnabled must be a boolean");
    assertStringIncludes(actions.message, "AlarmActions must be a list");
    assertStringIncludes(action.message, "AlarmActions.0 must be a string");
  });

  it("refuses a dimension the template got wrong", async () => {
    // Given templates misspelling half of a dimension, leaving one out, and
    // writing a dimension as something other than an object.
    const misspelled = await refusalFor({
      Dimensions: [{ Name: "Service", Vaule: "checkout" }],
    });
    const missing = await refusalFor({ Dimensions: [{ Name: "Service" }] });
    const shape = await refusalFor({ Dimensions: ["Service=checkout"] });

    // Then each is refused rather than dropped, which would leave the alarm
    // watching a different metric from the one the template named.
    assertStringIncludes(
      misspelled.message,
      "Vaule is not a Dimension property this simulation reads",
    );
    assertStringIncludes(missing.message, "Dimension.Value must be present");
    assertStringIncludes(shape.message, "Dimensions.0 must be an object");
  });
});
