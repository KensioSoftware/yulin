import { CreateTopicCommand } from "@aws-sdk/client-sns";
import {
  CreateQueueCommand,
  ReceiveMessageCommand,
  type Message,
} from "@aws-sdk/client-sqs";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertStringIncludes,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  deliverOrder,
  eventsRole,
} from "../../../../test/eventbridge/delivered-order.js";
import { SimAws } from "../../aws/sim-aws.js";

describe("EventBridge sending to a queue or topic as a role", () => {
  const scope = "us-east-1:888888888888";

  /** The messages waiting on a queue. */
  async function messagesOn(
    simAws: SimAws,
    QueueUrl: string | undefined,
  ): Promise<readonly Message[]> {
    const { Messages = [] } = await simAws.sqs().receiveMessage(
      new ReceiveMessageCommand({
        QueueUrl,
        MessageSystemAttributeNames: ["MessageGroupId"],
      }),
    );

    return Messages as Message[];
  }

  it("sends to a queue the role may write to and the queue policy says nothing of", async () => {
    // Given a queue with no policy.
    const simAws = new SimAws();
    const { QueueUrl } = await simAws
      .sqs()
      .createQueue(new CreateQueueCommand({ QueueName: "orders" }));
    const RoleArn = await eventsRole(simAws, "sqs:SendMessage");

    // When a target reaches it as the role.
    const orderId = await deliverOrder(simAws, {
      Arn: `arn:aws:sqs:${scope}:orders`,
      RoleArn,
    });

    // Then the event is on the queue.
    const messages = await messagesOn(simAws, QueueUrl);

    assertArrayLength(messages, 1);
    assertStringIncludes(String(messages[0].Body), orderId);
  });

  it("sends to a FIFO queue under the message group it reads from the event", async () => {
    // Given a FIFO queue that takes its deduplication id from the content.
    const simAws = new SimAws();
    const { QueueUrl } = await simAws.sqs().createQueue(
      new CreateQueueCommand({
        QueueName: "orders.fifo",
        Attributes: { FifoQueue: "true", ContentBasedDeduplication: "true" },
      }),
    );
    const RoleArn = await eventsRole(simAws, "sqs:SendMessage");

    // When a target names a path as its message group.
    const orderId = await deliverOrder(simAws, {
      Arn: `arn:aws:sqs:${scope}:orders.fifo`,
      RoleArn,
      SqsParameters: { MessageGroupId: "$.detail.orderId" },
    });

    // Then the message is in the order's own group.
    const messages = await messagesOn(simAws, QueueUrl);

    assertArrayLength(messages, 1);
    assertIdentical(messages[0].Attributes?.MessageGroupId, orderId);
  });

  it("records a queue and a topic the role may not write to", async () => {
    // Given a role allowed neither.
    const targets = [
      [`arn:aws:sqs:${scope}:orders`, "sqs:SendMessage"],
      [`arn:aws:sns:${scope}:orders`, "sns:Publish"],
    ] as const;

    for (const [Arn, action] of targets) {
      const simAws = new SimAws();

      // oxlint-disable-next-line no-await-in-loop
      await simAws
        .sqs()
        .createQueue(new CreateQueueCommand({ QueueName: "orders" }));
      // oxlint-disable-next-line no-await-in-loop
      await simAws
        .sns()
        .createTopic(new CreateTopicCommand({ Name: "orders" }));

      // oxlint-disable-next-line no-await-in-loop
      const RoleArn = await eventsRole(simAws, "events:PutEvents");

      // When a target reaches one as that role.
      // oxlint-disable-next-line no-await-in-loop
      await deliverOrder(simAws, { Arn, RoleArn });

      // Then the delivery failed, naming the action the role needs.
      const [failure] = simAws.eventBridge().deliveryFailures;

      assertNonNullable(failure);
      assertStringIncludes(failure.message, action);
    }
  });

  it("leaves a working rule with no failures behind it", async () => {
    // Given a topic a role may publish to.
    const simAws = new SimAws();

    await simAws.sns().createTopic(new CreateTopicCommand({ Name: "orders" }));

    const RoleArn = await eventsRole(simAws, "sns:Publish");

    // When a target reaches it as the role.
    await deliverOrder(simAws, { Arn: `arn:aws:sns:${scope}:orders`, RoleArn });

    // Then the topic took the event with no policy of its own to admit it.
    assertArrayEmpty(simAws.eventBridge().deliveryFailures);
  });
});
