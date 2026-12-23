import type { Target } from "@aws-sdk/client-eventbridge";
import { assertInstanceOf, assertStringIncludes } from "@kensio/smartass";
import { describe, it } from "vitest";
import { refusedTargets } from "../../../../../test/eventbridge/refused-targets.js";
import {
  SimEventBridgeUnsimulatedInputException,
  SimEventBridgeValidationException,
} from "../../error/sim-event-bridge.error.js";

const busArn = "arn:aws:events:us-east-1:888888888888:event-bus/audit";

const queueArn = "arn:aws:sqs:us-east-1:888888888888:orders";

describe("EventBridge target properties for one service", () => {
  it("refuses target properties it does not model rather than dropping them", async () => {
    // Given targets carrying each unmodelled property in turn.
    const unmodelled: readonly Target[] = [
      { Id: "t", Arn: queueArn, HttpParameters: { PathParameterValues: [] } },
      {
        Id: "t",
        Arn: queueArn,
        RunCommandParameters: { RunCommandTargets: [] },
      },
      { Id: "t", Arn: queueArn, AppSyncParameters: { GraphQLOperation: "q" } },
      { Id: "t", Arn: busArn, Input: "{}" },
      { Id: "t", Arn: busArn, InputPath: "$.detail" },
    ];

    // Then each is refused, so nothing looks configured that is not.
    for (const target of unmodelled) {
      // oxlint-disable-next-line no-await-in-loop
      const error = await refusedTargets([target]);

      assertInstanceOf(error, SimEventBridgeUnsimulatedInputException);
    }
  });

  it("refuses parameters written for another service", async () => {
    // Given a queue target carrying a stream's parameters, and a topic target
    // carrying a queue's.
    const stream = await refusedTargets([
      { Id: "t", Arn: queueArn, KinesisParameters: { PartitionKeyPath: "$" } },
    ]);
    const queue = await refusedTargets([
      {
        Id: "t",
        Arn: "arn:aws:sns:us-east-1:888888888888:orders",
        SqsParameters: { MessageGroupId: "orders" },
      },
    ]);

    // Then each is refused by the name of the parameters.
    assertInstanceOf(stream, SimEventBridgeValidationException);
    assertStringIncludes(stream.message, "KinesisParameters");
    assertInstanceOf(queue, SimEventBridgeValidationException);
    assertStringIncludes(queue.message, "SqsParameters");
  });

  it("refuses a target with no role where only a role reaches the service", async () => {
    // Given the services that have no resource policy to admit a rule.
    const arns = [
      "arn:aws:states:us-east-1:888888888888:stateMachine:orders",
      "arn:aws:kinesis:us-east-1:888888888888:stream/orders",
      "arn:aws:firehose:us-east-1:888888888888:deliverystream/orders",
    ];

    for (const Arn of arns) {
      // oxlint-disable-next-line no-await-in-loop
      const error = await refusedTargets([{ Id: "t", Arn }]);

      // Then each asks for the role.
      assertInstanceOf(error, SimEventBridgeValidationException);
      assertStringIncludes(error.message, "RoleArn is required");
    }
  });
});
