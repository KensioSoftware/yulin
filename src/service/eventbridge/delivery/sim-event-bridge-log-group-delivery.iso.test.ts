import {
  CreateLogGroupCommand,
  FilterLogEventsCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import {
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertStringIncludes,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { deliverOrder } from "../../../../test/eventbridge/delivered-order.js";
import { SimAws } from "../../aws/sim-aws.js";

describe("EventBridge delivery to a log group", () => {
  const scope = "us-east-1:888888888888";

  it("writes the event to a log group on a stream of its own", async () => {
    // Given a log group, named with the suffix the console gives its ARN.
    const simAws = new SimAws();
    const logGroupName = "/aws/events/orders";

    await simAws
      .logs()
      .createLogGroup(new CreateLogGroupCommand({ logGroupName }));

    // When an order is delivered.
    const orderId = await deliverOrder(simAws, {
      Arn: `arn:aws:logs:${scope}:log-group:${logGroupName}:*`,
    });

    // Then the event is one log event.
    const { events = [] } = await simAws
      .logs()
      .filterLogEvents(new FilterLogEventsCommand({ logGroupName }));

    assertArrayLength(events, 1);
    assertStringIncludes(events[0].message, orderId);
  });

  it("writes only the message a log group's template builds", async () => {
    // Given a target transforming the event into a timestamp and a message.
    const simAws = new SimAws();
    const logGroupName = "/aws/events/orders";

    await simAws
      .logs()
      .createLogGroup(new CreateLogGroupCommand({ logGroupName }));

    // When an order is delivered.
    const orderId = await deliverOrder(simAws, {
      Arn: `arn:aws:logs:${scope}:log-group:${logGroupName}`,
      InputTransformer: {
        InputPathsMap: { at: "$.time", id: "$.detail.orderId" },
        InputTemplate: '{"timestamp": <at>, "message": "placed <id>"}',
      },
    });

    // Then the log event is the message on its own.
    const { events = [] } = await simAws
      .logs()
      .filterLogEvents(new FilterLogEventsCommand({ logGroupName }));

    assertArrayLength(events, 1);
    assertIdentical(events[0].message, `placed ${orderId}`);
  });

  it("records a log group that is not there", async () => {
    // Given a target naming a log group nobody created.
    const simAws = new SimAws();

    // When an order is delivered.
    await deliverOrder(simAws, {
      Arn: `arn:aws:logs:${scope}:log-group:/aws/events/orders`,
    });

    // Then the failure says so.
    const [failure] = simAws.eventBridge().deliveryFailures;

    assertNonNullable(failure);
    assertStringIncludes(failure.message, "not a simulated CloudWatch Logs");
  });
});
