import {
  CreateQueueCommand,
  GetQueueAttributesCommand,
  SetQueueAttributesCommand,
} from "@aws-sdk/client-sqs";
import {
  assertArrayEmpty,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { simAwsWithQueue } from "../../../../test/sqs/queue-fixture.js";
import { SimAws } from "../../aws/sim-aws.js";
import { SimSqsInvalidParameterValue } from "../error/sim-sqs.error.js";

describe("SQS redrive allow policy", () => {
  const createDeadLetterQueue = async (
    simAws: SimAws,
    allow: object,
  ): Promise<string> => {
    await simAws.sqs().createQueue(
      new CreateQueueCommand({
        QueueName: "orders-dlq",
        Attributes: { RedriveAllowPolicy: JSON.stringify(allow) },
      }),
    );
    const arn = simAws.sqs().findQueue("orders-dlq")?.arn.value;
    assertNonNullable(arn);

    return arn;
  };

  const redriveTo = (
    deadLetterTargetArn: string,
  ): { RedrivePolicy: string } => ({
    RedrivePolicy: JSON.stringify({ deadLetterTargetArn, maxReceiveCount: 3 }),
  });

  it("refuses a source queue the dead-letter queue denies", async () => {
    // Given a queue that no queue may use as its dead-letter queue.
    const simAws = new SimAws();
    const arn = await createDeadLetterQueue(simAws, {
      redrivePermission: "denyAll",
    });

    // When a queue is created redriving to it.
    const error = await assertThrowsErrorAsync(async () => {
      await simAwsWithQueue(redriveTo(arn), simAws);
    });

    // Then it is refused.
    assertInstanceOf(error, SimSqsInvalidParameterValue);
    assertStringIncludes(error.message, "RedriveAllowPolicy");
  });

  it("admits only the queues a byQueue policy names", async () => {
    // Given a dead-letter queue open to one source queue.
    const simAws = new SimAws();
    const { queueUrl } = await simAwsWithQueue(undefined, simAws);
    const sourceArn = simAws.sqs().findQueue("orders")?.arn.value;
    const arn = await createDeadLetterQueue(simAws, {
      redrivePermission: "byQueue",
      sourceQueueArns: [sourceArn],
    });

    // When that queue and another redrive to it.
    await simAws.sqs().setQueueAttributes(
      new SetQueueAttributesCommand({
        QueueUrl: queueUrl,
        Attributes: redriveTo(arn),
      }),
    );
    const error = await assertThrowsErrorAsync(async () => {
      await simAws.sqs().createQueue(
        new CreateQueueCommand({
          QueueName: "returns",
          Attributes: redriveTo(arn),
        }),
      );
    });

    // Then only the first is let in.
    assertNonNullable(
      simAws.sqs().findQueue("orders")?.attributes.redrivePolicy,
    );
    assertInstanceOf(error, SimSqsInvalidParameterValue);
  });

  it("reports the policy and compares it when a queue is created again", async () => {
    // Given a queue with a redrive allow policy.
    const simAws = new SimAws();
    const allow = { redrivePermission: "allowAll" };
    await createDeadLetterQueue(simAws, allow);

    // When the queue is created again, with the same policy written with
    // other spacing and then with another policy.
    const again = await simAws.sqs().createQueue(
      new CreateQueueCommand({
        QueueName: "orders-dlq",
        Attributes: { RedriveAllowPolicy: JSON.stringify(allow, null, 2) },
      }),
    );
    const error = await assertThrowsErrorAsync(async () => {
      await createDeadLetterQueue(simAws, { redrivePermission: "denyAll" });
    });

    // Then the first is the same queue, which reports the policy it has, and
    // the second is refused.
    const read = await simAws.sqs().getQueueAttributes(
      new GetQueueAttributesCommand({
        QueueUrl: again.QueueUrl,
        AttributeNames: ["RedriveAllowPolicy"],
      }),
    );

    assertIdentical(
      read.Attributes?.["RedriveAllowPolicy"],
      JSON.stringify(allow),
    );
    assertIdentical(error.name, "QueueNameExists");
  });

  it("refuses a policy real SQS would refuse", async () => {
    // Given policies that each break one rule.
    const simAws = new SimAws();
    const invalid: readonly object[] = [
      {},
      { redrivePermission: "sometimes" },
      { redrivePermission: "allowAll", sourceQueueArns: ["arn"] },
      { redrivePermission: "byQueue" },
      { redrivePermission: "byQueue", sourceQueueArns: [] },
      { redrivePermission: "byQueue", sourceQueueArns: [7] },
      {
        redrivePermission: "byQueue",
        sourceQueueArns: Array.from({ length: 11 }, () => "arn"),
      },
    ];

    // When a queue is created with each, then none of them is taken.
    await Promise.all(
      invalid.map(async (policy) => {
        const error = await assertThrowsErrorAsync(async () => {
          await createDeadLetterQueue(simAws, policy);
        });

        assertInstanceOf(error, SimSqsInvalidParameterValue);
      }),
    );
  });

  it("tells apart policies listing different queues when a queue is created again", async () => {
    // Given a queue allowing one source queue, listed twice.
    const simAws = new SimAws();
    const allowing = (...sourceQueueArns: string[]): object => ({
      redrivePermission: "byQueue",
      sourceQueueArns,
    });
    const orders = "arn:aws:sqs:us-east-1:888888888888:orders";
    const refunds = "arn:aws:sqs:us-east-1:888888888888:refunds";
    const arn = await createDeadLetterQueue(simAws, allowing(orders, orders));

    // When it is created again allowing the same queue, and then two queues.
    const again = await createDeadLetterQueue(simAws, allowing(orders));
    const error = await assertThrowsErrorAsync(async () => {
      await createDeadLetterQueue(simAws, allowing(orders, refunds));
    });

    // Then only the second asks for a different queue.
    assertIdentical(again, arn);
    assertIdentical(error.name, "QueueNameExists");
  });

  it("applies a policy declared in a template", async () => {
    // Given a template whose dead-letter queue denies every source queue.
    const simAws = new SimAws();
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "orders",
      template: {
        Resources: {
          OrdersDlq: {
            Type: "AWS::SQS::Queue",
            Properties: {
              QueueName: "orders-dlq",
              RedriveAllowPolicy: { redrivePermission: "denyAll" },
            },
          },
        },
      },
    });

    // When a queue is created redriving to it.
    const arn = simAws.sqs().findQueue("orders-dlq")?.arn.value;
    assertNonNullable(arn);
    const error = await assertThrowsErrorAsync(async () => {
      await simAwsWithQueue(redriveTo(arn), simAws);
    });

    // Then it is refused, and the template has nothing left unapplied.
    assertInstanceOf(error, SimSqsInvalidParameterValue);
    assertArrayEmpty(stack.ignoredProperties);
  });
});
