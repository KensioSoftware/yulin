import { CreateUserCommand, PutUserPolicyCommand } from "@aws-sdk/client-iam";
import {
  ReceiveMessageCommand,
  SendMessageCommand,
  SetQueueAttributesCommand,
} from "@aws-sdk/client-sqs";
import {
  assertIdentical,
  assertNonNullable,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { simAwsWithQueue } from "../../../../../test/sqs/queue-fixture.js";
import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { simIamPolicyDocumentFactory } from "../../../iam/policy/sim-iam-policy-document.factory.js";
import { SimSqs } from "../../sim-sqs.js";

describe("SQS SenderId", () => {
  const senderOf = async (
    simAws: SimAws,
    queueUrl: string,
    caller: SimAwsCaller,
  ): Promise<string | undefined> => {
    await simAws
      .sqs()
      .sendMessage(
        new SendMessageCommand({ QueueUrl: queueUrl, MessageBody: "order-1" }),
        { caller },
      );
    const received = await simAws.sqs().receiveMessage(
      new ReceiveMessageCommand({
        QueueUrl: queueUrl,
        MessageSystemAttributeNames: ["SenderId"],
      }),
    );
    assertNonNullable(received.Messages?.[0]);

    return received.Messages[0].Attributes?.["SenderId"];
  };

  it("reports the unique id of the User that sent a message", async () => {
    // Given a User allowed to send.
    const { simAws, queueUrl } = await simAwsWithQueue();
    const { User: user } = await simAws
      .iam()
      .createUser(new CreateUserCommand({ UserName: "clerk" }));
    await simAws.iam().putUserPolicy(
      new PutUserPolicyCommand({
        UserName: "clerk",
        PolicyName: "Send",
        PolicyDocument: simIamPolicyDocumentFactory.make({
          Statement: { Action: "sqs:SendMessage", Resource: "*" },
        }),
      }),
    );

    // When the User sends a message.
    const senderId = await senderOf(simAws, queueUrl, {
      kind: "arn",
      arn: user.Arn,
    });

    // Then the consumer sees the User's id.
    assertIdentical(senderId, user.UserId);
  });

  it("reports no id for a service, which has no IAM record", async () => {
    // Given a queue that admits EventBridge.
    const { simAws, queueUrl } = await simAwsWithQueue();
    await simAws.sqs().setQueueAttributes(
      new SetQueueAttributesCommand({
        QueueUrl: queueUrl,
        Attributes: {
          Policy: simIamPolicyDocumentFactory.make({
            Statement: {
              Principal: { Service: "events.amazonaws.com" },
              Action: "sqs:SendMessage",
              Resource: "*",
            },
          }),
        },
      }),
    );

    // When EventBridge sends a message.
    const senderId = await senderOf(simAws, queueUrl, {
      kind: "service",
      service: "events.amazonaws.com",
    });

    // Then the attribute is left out.
    assertUndefined(senderId);
  });

  it("reports no id from simulated SQS used without IAM", async () => {
    // Given simulated SQS constructed on its own.
    const sqs = new SimSqs();
    const { QueueUrl } = await sqs.createQueue({
      input: { QueueName: "orders" },
    });

    // When a message is sent and received.
    await sqs.sendMessage({ input: { QueueUrl, MessageBody: "order-1" } });
    const received = await sqs.receiveMessage({
      input: { QueueUrl, MessageSystemAttributeNames: ["All"] },
    });

    // Then the message arrives with no sender.
    assertNonNullable(received.Messages?.[0]);
    assertUndefined(received.Messages[0].Attributes?.["SenderId"]);
  });
});
