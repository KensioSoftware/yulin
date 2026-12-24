import { CreateUserCommand, PutUserPolicyCommand } from "@aws-sdk/client-iam";
import {
  AddPermissionCommand,
  type AddPermissionCommandInput,
  DeleteQueueCommand,
  GetQueueAttributesCommand,
  RemovePermissionCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";
import {
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { simAwsWithQueue } from "../../../../../test/sqs/queue-fixture.js";
import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import { simIamPolicyDocumentFactory } from "../../../iam/policy/sim-iam-policy-document.factory.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";

const partnerAccountId = "222222222222";

describe("SQS AddPermission and RemovePermission", () => {
  const partnerUser = async (
    simAws: SimAws,
    action = "sqs:SendMessage",
  ): Promise<SimAwsCaller> => {
    const iam = simAws.account(partnerAccountId).iam();
    const created = await iam.createUser(
      new CreateUserCommand({ UserName: "buyer" }),
    );
    await iam.putUserPolicy(
      new PutUserPolicyCommand({
        UserName: "buyer",
        PolicyName: "Send",
        PolicyDocument: simIamPolicyDocumentFactory.make({
          Statement: { Action: action, Resource: "*" },
        }),
      }),
    );

    return { kind: "arn", arn: created.User.Arn };
  };

  const sendAsPartner = async (
    simAws: SimAws,
    queueUrl: string,
    caller: SimAwsCaller,
  ): Promise<string | undefined> => {
    const sent = await simAws
      .sqs()
      .sendMessage(
        new SendMessageCommand({ QueueUrl: queueUrl, MessageBody: "order-1" }),
        { caller },
      );

    return sent.MessageId;
  };

  const add = async (
    simAws: SimAws,
    queueUrl: string,
    input: Partial<AddPermissionCommandInput> = {},
  ): Promise<void> => {
    await simAws.sqs().addPermission(
      new AddPermissionCommand({
        QueueUrl: queueUrl,
        Label: "partner",
        AWSAccountIds: [partnerAccountId],
        Actions: ["SendMessage"],
        ...input,
      }),
    );
  };

  const policyOf = async (
    simAws: SimAws,
    queueUrl: string,
  ): Promise<string | undefined> => {
    const read = await simAws.sqs().getQueueAttributes(
      new GetQueueAttributesCommand({
        QueueUrl: queueUrl,
        AttributeNames: ["Policy"],
      }),
    );

    return read.Attributes?.["Policy"];
  };

  it("lets another Account use the queue until the permission is removed", async () => {
    // Given a queue shared with a partner Account.
    const { simAws, queueUrl } = await simAwsWithQueue();
    await add(simAws, queueUrl);
    const buyer = await partnerUser(simAws);

    // When the partner sends, and sends again once the permission is gone.
    const sent = await sendAsPartner(simAws, queueUrl, buyer);
    await simAws
      .sqs()
      .removePermission(
        new RemovePermissionCommand({ QueueUrl: queueUrl, Label: "partner" }),
      );
    const error = await assertThrowsErrorAsync(async () => {
      await sendAsPartner(simAws, queueUrl, buyer);
    });

    // Then only the first send goes through, and no policy is left.
    assertNonNullable(sent);
    assertInstanceOf(error, SimIamAccessDenied);
    assertUndefined(await policyOf(simAws, queueUrl));
  });

  it("writes one labelled statement into the queue policy", async () => {
    // Given a queue already shared under one label.
    const { simAws, queueUrl } = await simAwsWithQueue();
    await add(simAws, queueUrl, {
      Label: "readers",
      AWSAccountIds: [partnerAccountId, "333333333333"],
      Actions: ["ReceiveMessage", "DeleteMessage"],
    });

    // When a second permission is added and the first removed.
    await add(simAws, queueUrl);
    await simAws
      .sqs()
      .removePermission(
        new RemovePermissionCommand({ QueueUrl: queueUrl, Label: "readers" }),
      );

    // Then the policy is the document real SQS writes for the second.
    const queueArn = simAws.sqs().findQueue("orders")?.arn.value;

    assertIdentical(
      await policyOf(simAws, queueUrl),
      JSON.stringify({
        Version: "2012-10-17",
        Id: `${String(queueArn)}/SQSDefaultPolicy`,
        Statement: [
          {
            Sid: "partner",
            Effect: "Allow",
            Principal: { AWS: `arn:aws:iam::${partnerAccountId}:root` },
            Action: "SQS:SendMessage",
            Resource: queueArn,
          },
        ],
      }),
    );
  });

  it("keeps the queue owner's actions out of a permission for everything", async () => {
    // Given a queue shared with a partner allowed every SQS action.
    const { simAws, queueUrl } = await simAwsWithQueue();
    await add(simAws, queueUrl, { Actions: ["*"] });
    const buyer = await partnerUser(simAws, "sqs:*");

    // When the partner sends a message and then deletes the queue.
    const sent = await sendAsPartner(simAws, queueUrl, buyer);
    const error = await assertThrowsErrorAsync(async () => {
      await simAws
        .sqs()
        .deleteQueue(new DeleteQueueCommand({ QueueUrl: queueUrl }), {
          caller: buyer,
        });
    });

    // Then only the send is allowed.
    assertNonNullable(sent);
    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(error.message, "sqs:DeleteQueue");
    assertNonNullable(simAws.sqs().findQueue("orders"));
  });

  it("refuses a permission the queue policy has no room for", async () => {
    // Given one queue with twenty statements in its policy, and another with
    // fifty principals.
    const { simAws, queueUrl } = await simAwsWithQueue();
    for (let label = 1; label <= 20; label += 1) {
      // oxlint-disable-next-line no-await-in-loop -- each permission is added to the policy the last one left
      await add(simAws, queueUrl, { Label: String(label) });
    }

    const accounts = Array.from({ length: 50 }, (_, index) =>
      String(100_000_000_000 + index),
    );
    const other = await simAwsWithQueue();
    await add(other.simAws, other.queueUrl, { AWSAccountIds: accounts });

    // When each is given one more.
    const statements = await assertThrowsErrorAsync(async () => {
      await add(simAws, queueUrl, { Label: "21" });
    });
    const principals = await assertThrowsErrorAsync(async () => {
      await add(other.simAws, other.queueUrl, { Label: "one-more" });
    });

    // Then both are over a limit.
    assertIdentical(statements.name, "OverLimit");
    assertStringIncludes(statements.message, "21 statements");
    assertIdentical(principals.name, "OverLimit");
    assertStringIncludes(principals.message, "51 principals");
  });

  it("refuses a label that is taken, malformed or missing", async () => {
    // Given a queue shared under one label.
    const { simAws, queueUrl } = await simAwsWithQueue();
    await add(simAws, queueUrl);
    const refused = async (
      input: Partial<AddPermissionCommandInput>,
    ): Promise<Error> =>
      await assertThrowsErrorAsync(async () => {
        await add(simAws, queueUrl, input);
      });

    // When more permissions are added under labels that cannot be used.
    const taken = await refused({});
    const malformed = await refused({ Label: "a label" });
    const missing = await refused({ Label: undefined });

    // Then each is refused.
    assertStringIncludes(taken.message, "Already exists");
    assertIdentical(malformed.name, "InvalidParameterValue");
    assertIdentical(missing.name, "MissingParameter");
  });

  it("refuses actions and Accounts a permission cannot name", async () => {
    // Given a queue.
    const { simAws, queueUrl } = await simAwsWithQueue();
    const refused = async (
      input: Partial<AddPermissionCommandInput>,
    ): Promise<Error> =>
      await assertThrowsErrorAsync(async () => {
        await add(simAws, queueUrl, input);
      });

    // When permissions name an owner-only action, too many actions, none, and
    // an Account id that is not one.
    const ownerOnly = await refused({ Actions: ["DeleteQueue"] });
    const tooMany = await refused({
      Actions: Array.from({ length: 8 }, () => "SendMessage"),
    });
    const none = await refused({ Actions: [] });
    const badAccount = await refused({ AWSAccountIds: ["partner"] });

    // Then each is refused under its own name.
    assertStringIncludes(ownerOnly.message, "Only the queue owner");
    assertIdentical(tooMany.name, "OverLimit");
    assertIdentical(none.name, "MissingParameter");
    assertIdentical(badAccount.name, "InvalidParameterValue");
  });

  it("refuses to remove a label the policy does not have", async () => {
    // Given a queue with no policy.
    const { simAws, queueUrl } = await simAwsWithQueue();

    // When a permission is removed from it.
    const error = await assertThrowsErrorAsync(async () => {
      await simAws
        .sqs()
        .removePermission(
          new RemovePermissionCommand({ QueueUrl: queueUrl, Label: "partner" }),
        );
    });

    // Then it is refused.
    assertIdentical(error.name, "InvalidParameterValue");
  });
});
