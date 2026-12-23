/**
 * The queues an SNS test delivers to, and what they received.
 *
 * This lives under `test/` for the same reasons as `test/sns/topic-fixture.ts`:
 * eslint rejects a test file that exports helpers alongside its own `describe`
 * calls, and `test/**` is type-checked with everything else, excluded from the
 * published build, not collected as a suite, and not counted in coverage.
 */

import {
  CreateQueueCommand,
  ReceiveMessageCommand,
  SetQueueAttributesCommand,
} from "@aws-sdk/client-sqs";
import { assertNonNullable } from "@kensio/smartass";

import type { SimAws } from "../../src/service/aws/sim-aws.js";
import type { AwsRegionName } from "../../src/service/aws/sim-aws-region.js";
import type { SimSqsReceivedMessage } from "../../src/service/sqs/command/message/receive.command.js";

/**
 * An Account and Region a queue lives in, when it is not the default one.
 */
export interface SimSnsScope {
  readonly accountId?: string;
  readonly regionName?: AwsRegionName;
}

/**
 * A queue policy admitting SNS to send to a queue for one topic.
 *
 * This is the grant real SNS needs on the queue's side, and it is the one AWS
 * documents: the service principal, the send action, and the topic it is
 * sending for as `aws:SourceArn`.
 */
export function simSnsQueuePolicy(queueArn: string, topicArn: string): string {
  return JSON.stringify({
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { Service: "sns.amazonaws.com" },
        Action: "sqs:SendMessage",
        Resource: queueArn,
        Condition: { ArnLike: { "aws:SourceArn": topicArn } },
      },
    ],
  });
}

/**
 * Create a queue in a scope whose policy admits SNS for a topic, and leave it
 * unsubscribed. A name ending in `.fifo` makes a FIFO queue.
 */
export async function simSnsAdmittingQueue(
  simAws: SimAws,
  queueName: string,
  topicArn: string,
  scope: SimSnsScope = {},
): Promise<{ queueUrl: string; queueArn: string }> {
  const accountId = scope.accountId ?? simAws.defaultAccountId;
  const regionName = scope.regionName ?? simAws.defaultRegionName;
  const sqs = simAws.account(accountId).region(regionName).sqs();
  const created = await sqs.createQueue(
    new CreateQueueCommand({
      QueueName: queueName,
      ...(queueName.endsWith(".fifo") && {
        Attributes: { FifoQueue: "true" },
      }),
    }),
  );

  assertNonNullable(created.QueueUrl, "CreateQueue answered with a queue URL");

  const queueArn = `arn:aws:sqs:${regionName}:${accountId}:${queueName}`;

  await sqs.setQueueAttributes(
    new SetQueueAttributesCommand({
      QueueUrl: created.QueueUrl,
      Attributes: { Policy: simSnsQueuePolicy(queueArn, topicArn) },
    }),
  );

  return { queueUrl: created.QueueUrl, queueArn };
}

/**
 * Wait for delivery, then take everything a queue received, in order and with
 * its system attributes.
 */
export async function simSnsReceivedMessages(
  simAws: SimAws,
  queueUrl: string,
  scope: SimSnsScope = {},
): Promise<readonly SimSqsReceivedMessage[]> {
  await simAws.backgroundTasksComplete();

  const received = await simAws
    .account(scope.accountId ?? simAws.defaultAccountId)
    .region(scope.regionName ?? simAws.defaultRegionName)
    .sqs()
    .receiveMessage(
      new ReceiveMessageCommand({
        QueueUrl: queueUrl,
        MaxNumberOfMessages: 10,
        MessageSystemAttributeNames: ["All"],
      }),
    );

  return received.Messages ?? [];
}
