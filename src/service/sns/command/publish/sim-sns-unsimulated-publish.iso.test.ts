import { PublishCommand } from "@aws-sdk/client-sns";
import { assertInstanceOf, assertThrowsErrorAsync } from "@kensio/smartass";
import { describe, it } from "vitest";
import { simAwsWithTopic } from "../../../../../test/sns/topic-fixture.js";
import {
  SimSnsInvalidParameterException,
  SimSnsUnsimulatedInputException,
} from "../../error/sim-sns.error.js";

describe("SNS unsimulated publish input", () => {
  it("refuses a publish to a mobile push endpoint", async () => {
    // Given a topic.
    const { simAws } = await simAwsWithTopic();

    // When a publish names a mobile push endpoint.
    const error = await assertThrowsErrorAsync(async () => {
      await simAws.sns().publish(
        new PublishCommand({
          TargetArn: "arn:aws:sns:us-east-1:888888888888:endpoint/APNS/app/1",
          Message: "order-1",
        }),
      );
    });

    // Then it is refused. A message id would be for a message that reached
    // nothing.
    assertInstanceOf(error, SimSnsUnsimulatedInputException);
  });

  it("refuses a publish naming both a topic and a phone number", async () => {
    // Given a topic.
    const { simAws, topicArn } = await simAwsWithTopic();

    // When a publish names both targets.
    const error = await assertThrowsErrorAsync(async () => {
      await simAws.sns().publish(
        new PublishCommand({
          TopicArn: topicArn,
          PhoneNumber: "+15550100",
          Message: "order-1",
        }),
      );
    });

    // Then it is refused rather than one of the two silently winning.
    assertInstanceOf(error, SimSnsInvalidParameterException);
  });
});
