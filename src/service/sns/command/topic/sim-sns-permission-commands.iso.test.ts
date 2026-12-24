import {
  AddPermissionCommand,
  PublishCommand,
  RemovePermissionCommand,
} from "@aws-sdk/client-sns";
import {
  assertArrayLength,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import {
  simAwsWithPublishingRole,
  simAwsWithTopic,
} from "../../../../../test/sns/topic-fixture.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import {
  SimSnsAuthorizationErrorException,
  SimSnsInvalidParameterException,
} from "../../error/sim-sns.error.js";

describe("SNS topic permission commands", () => {
  const callerAccountId = "222222222222";

  async function allowPublish(
    simAws: SimAws,
    topicArn: string,
    label = "partners",
  ): Promise<void> {
    await simAws.sns().addPermission(
      new AddPermissionCommand({
        TopicArn: topicArn,
        Label: label,
        AWSAccountId: [callerAccountId],
        ActionName: ["Publish"],
      }),
    );
  }

  it("lets another Account publish until the permission is removed", async () => {
    // Given a Role in another Account that its own Account allows to publish.
    const { simAws, topicArn } = await simAwsWithTopic();
    const arn = await simAwsWithPublishingRole(simAws, callerAccountId, true);
    const publish = async (): Promise<string | undefined> => {
      const { MessageId: messageId } = await simAws
        .sns()
        .publish(
          new PublishCommand({ TopicArn: topicArn, Message: "order-1" }),
          { caller: { kind: "arn", arn } },
        );

      return messageId;
    };

    // When the topic allows that Account, and then stops allowing it.
    const before = await assertThrowsErrorAsync(publish);
    await allowPublish(simAws, topicArn);
    const allowed = await publish();
    await simAws
      .sns()
      .removePermission(
        new RemovePermissionCommand({ TopicArn: topicArn, Label: "partners" }),
      );
    const after = await assertThrowsErrorAsync(publish);

    // Then the Role publishes only while the permission stands.
    assertInstanceOf(before, SimSnsAuthorizationErrorException);
    assertNonNullable(allowed);
    assertInstanceOf(after, SimSnsAuthorizationErrorException);
    assertUndefined(simAws.sns().findTopic("orders")?.attributes.policy);
  });

  it("keeps one statement per label", async () => {
    // Given a topic with a labelled permission.
    const { simAws, topicArn } = await simAwsWithTopic();
    await allowPublish(simAws, topicArn);

    // When the label is used again, and another label is used, and a label that
    // is not there is removed.
    const error = await assertThrowsErrorAsync(async () => {
      await allowPublish(simAws, topicArn);
    });
    await allowPublish(simAws, topicArn, "suppliers");
    await simAws
      .sns()
      .removePermission(
        new RemovePermissionCommand({ TopicArn: topicArn, Label: "absent" }),
      );

    // Then the repeat is refused, and the policy holds the other two.
    const policy = simAws.sns().findTopic("orders")?.attributes.policy;

    assertInstanceOf(error, SimSnsInvalidParameterException);
    assertNonNullable(policy);
    assertArrayLength(
      (JSON.parse(policy.value) as { Statement: readonly unknown[] }).Statement,
      2,
    );
  });

  it("refuses a permission real SNS would refuse", async () => {
    // Given a topic.
    const { simAws, topicArn } = await simAwsWithTopic();
    const valid = {
      TopicArn: topicArn,
      Label: "partners",
      AWSAccountId: [callerAccountId],
      ActionName: ["Publish"],
    };

    // When a permission is missing a part, or names an Account or an action
    // that is not one.
    const refusals = await Promise.all(
      [
        { ...valid, Label: "" },
        { ...valid, AWSAccountId: [] },
        { ...valid, AWSAccountId: ["partner"] },
        { ...valid, ActionName: undefined },
        { ...valid, ActionName: ["CreateTopic"] },
      ].map(async (input) =>
        assertThrowsErrorAsync(async () => {
          await simAws.sns().addPermission({ input });
        }),
      ),
    );

    // Then each is refused.
    for (const error of refusals) {
      assertInstanceOf(error, SimSnsInvalidParameterException);
    }

    assertStringIncludes(refusals[4]?.message ?? "", "out of service scope");
  });
});
