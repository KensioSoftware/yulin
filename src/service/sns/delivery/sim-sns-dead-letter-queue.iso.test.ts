import { DeleteFunctionCommand } from "@aws-sdk/client-lambda";
import {
  PublishCommand,
  SetSubscriptionAttributesCommand,
  SubscribeCommand,
} from "@aws-sdk/client-sns";
import { DeleteQueueCommand } from "@aws-sdk/client-sqs";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertStringIncludes,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { simSnsSubscribedFunction } from "../../../../test/sns/function-fixture.js";
import {
  simSnsAdmittingQueue,
  simSnsReceivedMessages,
} from "../../../../test/sns/queue-fixture.js";
import {
  simSnsDeliveredMessage,
  simSnsSubscribedQueue,
} from "../../../../test/sns/subscription-fixture.js";
import {
  simAwsWithFifoTopic,
  simAwsWithTopic,
} from "../../../../test/sns/topic-fixture.js";
import type { SimAws } from "../../aws/sim-aws.js";

describe("SNS subscription dead-letter queues", () => {
  /** Point a topic's one subscription at a dead-letter queue. */
  async function redrive(
    simAws: SimAws,
    topicArn: string,
    endpoint: string,
    queueArn: string,
    protocol = "sqs",
  ): Promise<string> {
    const subscribed = await simAws.sns().subscribe(
      new SubscribeCommand({
        TopicArn: topicArn,
        Protocol: protocol,
        Endpoint: endpoint,
      }),
    );

    await simAws.sns().setSubscriptionAttributes(
      new SetSubscriptionAttributesCommand({
        SubscriptionArn: subscribed.SubscriptionArn,
        AttributeName: "RedrivePolicy",
        AttributeValue: JSON.stringify({ deadLetterTargetArn: queueArn }),
      }),
    );

    return String(subscribed.SubscriptionArn);
  }

  it("keeps a message for a queue that has gone", async () => {
    // Given a subscription with a dead-letter queue, whose own queue is then
    // deleted.
    const { simAws, topicArn } = await simAwsWithTopic();
    const { queueUrl, queueArn } = await simSnsSubscribedQueue(
      simAws,
      "fulfilment",
      topicArn,
    );
    const deadLetter = await simSnsAdmittingQueue(simAws, "dead", topicArn);
    await redrive(simAws, topicArn, queueArn, deadLetter.queueArn);
    await simAws
      .sqs()
      .deleteQueue(new DeleteQueueCommand({ QueueUrl: queueUrl }));

    // When a message is published.
    const published = await simAws
      .sns()
      .publish(new PublishCommand({ TopicArn: topicArn, Message: "order-1" }));

    // Then the dead-letter queue holds the envelope the queue would have had,
    // and the failed delivery is still recorded.
    const body = await simSnsDeliveredMessage(simAws, deadLetter.queueUrl);

    assertNonNullable(body);
    assertStringIncludes(body, String(published.MessageId));
    const failures = simAws.sns().deliveryFailures;

    assertArrayLength(failures, 1);
    assertIdentical(failures[0].endpointArn, queueArn);
  });

  it("keeps the order of messages from a FIFO topic", async () => {
    // Given a FIFO topic's subscription to a queue that is not there, with a
    // FIFO dead-letter queue.
    const { simAws, topicArn } = await simAwsWithFifoTopic();
    const deadLetter = await simSnsAdmittingQueue(
      simAws,
      "dead.fifo",
      topicArn,
    );
    await redrive(
      simAws,
      topicArn,
      "arn:aws:sqs:us-east-1:888888888888:absent.fifo",
      deadLetter.queueArn,
    );

    // When several messages are published to one group.
    const bodies = ["placed", "paid", "packed", "sent"];

    for (const body of bodies) {
      // eslint-disable-next-line no-await-in-loop -- publishes are ordered.
      await simAws.sns().publish(
        new PublishCommand({
          TopicArn: topicArn,
          Message: body,
          MessageGroupId: "customer-1",
          MessageDeduplicationId: body,
        }),
      );
    }

    // Then the dead-letter queue holds them in that order, under that group.
    const received = await simSnsReceivedMessages(simAws, deadLetter.queueUrl);

    assertArrayEquals(
      received.map(
        (message) => (JSON.parse(message.Body) as { Message?: string }).Message,
      ),
      bodies,
    );
    assertTrue(
      received.every(
        (message) => message.Attributes?.["MessageGroupId"] === "customer-1",
      ),
    );
  });

  it("keeps a message for a function that has gone", async () => {
    // Given a function subscription with a dead-letter queue, whose function is
    // then deleted.
    const { simAws, topicArn } = await simAwsWithTopic();
    const { functionArn } = await simSnsSubscribedFunction(
      simAws,
      "audit",
      topicArn,
    );
    const deadLetter = await simSnsAdmittingQueue(simAws, "dead", topicArn);
    await redrive(simAws, topicArn, functionArn, deadLetter.queueArn, "lambda");
    await simAws
      .lambda()
      .deleteFunction(new DeleteFunctionCommand({ FunctionName: "audit" }));

    // When a message is published.
    await simAws
      .sns()
      .publish(new PublishCommand({ TopicArn: topicArn, Message: "order-1" }));

    // Then the dead-letter queue holds it.
    assertNonNullable(
      await simSnsDeliveredMessage(simAws, deadLetter.queueUrl),
    );
  });

  it("leaves a function that throws to Lambda", async () => {
    // Given a subscribed function that throws, and a dead-letter queue.
    const { simAws, topicArn } = await simAwsWithTopic();
    const { functionArn, events } = await simSnsSubscribedFunction(
      simAws,
      "audit",
      topicArn,
      {
        onEvent: () => {
          throw new Error("no thanks");
        },
      },
    );
    const deadLetter = await simSnsAdmittingQueue(simAws, "dead", topicArn);
    await redrive(simAws, topicArn, functionArn, deadLetter.queueArn, "lambda");

    // When a message is published.
    await simAws
      .sns()
      .publish(new PublishCommand({ TopicArn: topicArn, Message: "order-1" }));

    // Then the function was reached, and the dead-letter queue stays empty.
    // SNS delivered the message once Lambda accepted it.
    assertUndefined(await simSnsDeliveredMessage(simAws, deadLetter.queueUrl));
    assertArrayLength(events, 1);
  });

  it("records a dead-letter queue it cannot reach", async () => {
    // Given a subscription whose queue and dead-letter queue are both absent.
    const { simAws, topicArn } = await simAwsWithTopic();
    const absent = "arn:aws:sqs:us-east-1:888888888888:absent";
    await redrive(simAws, topicArn, absent, `${absent}-dead`);

    // When a message is published.
    await simAws
      .sns()
      .publish(new PublishCommand({ TopicArn: topicArn, Message: "order-1" }));
    await simAws.backgroundTasksComplete();

    // Then both failures are recorded.
    const failures = simAws.sns().deliveryFailures;

    assertArrayLength(failures, 2);
    assertIdentical(failures[1].endpointArn, `${absent}-dead`);
  });

  it("delivers to nothing else once the policy is taken off", async () => {
    // Given a subscription whose dead-letter queue is removed again.
    const { simAws, topicArn } = await simAwsWithTopic();
    const deadLetter = await simSnsAdmittingQueue(simAws, "dead", topicArn);
    const absent = "arn:aws:sqs:us-east-1:888888888888:absent";
    const subscriptionArn = await redrive(
      simAws,
      topicArn,
      absent,
      deadLetter.queueArn,
    );
    await simAws.sns().setSubscriptionAttributes(
      new SetSubscriptionAttributesCommand({
        SubscriptionArn: subscriptionArn,
        AttributeName: "RedrivePolicy",
        AttributeValue: "",
      }),
    );

    // When a message is published.
    await simAws
      .sns()
      .publish(new PublishCommand({ TopicArn: topicArn, Message: "order-1" }));

    // Then the dead-letter queue receives nothing.
    assertArrayEmpty(await simSnsReceivedMessages(simAws, deadLetter.queueUrl));
  });
});
