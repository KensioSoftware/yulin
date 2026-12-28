import {
  PutMetricFilterCommand,
  PutSubscriptionFilterCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import {
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertObjectEquals,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simLogsDecodedDelivery,
  simLogsSubscribedGroupName as logGroupName,
  simLogsSubscribedStreamName as logStreamName,
  simLogsWithTracker,
  simLogsWriteLines,
} from "../../../../test/logs/subscription-fixture.js";
import { SimLogsLimitExceededException } from "../error/sim-logs.error.js";

describe("CloudWatch Logs subscription filter delivery", () => {
  it("delivers matched events to a Lambda destination", async () => {
    // Given a log group subscribed to an error tracker function.
    const { simAws, received, trackerArn } = await simLogsWithTracker();

    await simAws.logs().putSubscriptionFilter(
      new PutSubscriptionFilterCommand({
        logGroupName,
        filterName: "errors-to-tracker",
        filterPattern: "ERROR",
        destinationArn: trackerArn,
      }),
    );

    // When the group is written to.
    await simLogsWriteLines(simAws, [
      "INFO starting up",
      "ERROR order has no items",
    ]);

    // Then the tracker was handed the matching line and nothing else, in the
    // gzipped and base64 encoded shape every real subscription handler
    // decodes.
    assertArrayLength(received, 1);

    const document = simLogsDecodedDelivery(received.at(0));

    assertIdentical(document.messageType, "DATA_MESSAGE");
    assertIdentical(document.owner, simAws.defaultAccountId);
    assertIdentical(document.logGroup, logGroupName);
    assertIdentical(document.logStream, logStreamName);
    assertArrayEquals(document.subscriptionFilters, ["errors-to-tracker"]);
    assertArrayEquals(
      document.logEvents.map((event) => event.message),
      ["ERROR order has no items"],
    );
  });

  it("carries the fields a space-delimited pattern read", async () => {
    // Given a subscription whose pattern names the fields of the line.
    const { simAws, received, trackerArn } = await simLogsWithTracker();

    await simAws.logs().putSubscriptionFilter(
      new PutSubscriptionFilterCommand({
        logGroupName,
        filterName: "errors-to-tracker",
        filterPattern: "[level = ERROR, message]",
        destinationArn: trackerArn,
      }),
    );

    // When the group is written to.
    await simLogsWriteLines(simAws, ["ERROR order has no items"]);

    // Then the delivery names each field without its dollar sign.
    const [event] = simLogsDecodedDelivery(received.at(0)).logEvents;

    assertObjectEquals(event?.extractedFields ?? {}, {
      level: "ERROR",
      message: "order has no items",
    });
  });

  it("refuses a sixth filter pattern holding a regular expression", async () => {
    // Given a log group with five metric filters matching on expressions.
    const { simAws, trackerArn } = await simLogsWithTracker();
    const put = async (index: number): Promise<unknown> =>
      await simAws.logs().putMetricFilter(
        new PutMetricFilterCommand({
          logGroupName,
          filterName: `errors-${index}`,
          filterPattern: "%ERR.*%",
          metricTransformations: [
            {
              metricNamespace: "Orders",
              metricName: "Errors",
              metricValue: "1",
            },
          ],
        }),
      );

    await Promise.all([1, 2, 3, 4, 5].map(async (index) => await put(index)));

    // When one of the five is replaced, and a subscription filter with one
    // more expression is put.
    await put(5);
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.logs().putSubscriptionFilter(
          new PutSubscriptionFilterCommand({
            logGroupName,
            filterName: "errors-to-tracker",
            filterPattern: "%ERR.*%",
            destinationArn: trackerArn,
          }),
        ),
    );

    // Then the limit counts both kinds of filter together.
    assertInstanceOf(error, SimLogsLimitExceededException);
  });

  it("delivers what a Lambda function logged for itself", async () => {
    // Given a subscription on the log group a function writes to, and nothing
    // calling PutLogEvents directly.
    const { simAws, received, trackerArn } = await simLogsWithTracker();

    await simAws.logs().putSubscriptionFilter(
      new PutSubscriptionFilterCommand({
        logGroupName,
        filterName: "errors-to-tracker",
        filterPattern: "ERROR",
        destinationArn: trackerArn,
      }),
    );

    // When a simulated service records output into that group.
    simAws
      .logs()
      .serviceWriter()
      .write(logGroupName, logStreamName, ["ERROR order failed"]);
    await simAws.backgroundTasksComplete();

    // Then the subscription picked it up, so a handler's own output reaches
    // the function subscribed to its logs.
    assertArrayLength(received, 1);
    assertArrayEquals(
      simLogsDecodedDelivery(received.at(0)).logEvents.map(
        (event) => event.message,
      ),
      ["ERROR order failed"],
    );
  });
});
