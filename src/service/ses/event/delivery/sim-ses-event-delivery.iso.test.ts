import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { SendEmailCommand } from "@aws-sdk/client-sesv2";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertArrayEquals,
  assertIdentical,
  assertNonNullable,
  assertObjectMatches,
  assertStringIncludes,
} from "@kensio/smartass";
import { afterEach, beforeEach, describe, it, vi } from "vitest";

import {
  simAwsSendingEmail,
  simSesEventQueue,
  simSesEventSetName,
  simSesEventWelcome,
  simSesPublishesTo,
} from "../../../../../test/ses/ses-event-fixture.js";
import {
  deliveredObjectBody,
  deliveredObjectKeys,
  makeFirehoseDelivery,
} from "../../../../../test/firehose/firehose-delivery-fixture.js";
import {
  simSnsAdmittingQueue,
  simSnsReceivedMessages,
} from "../../../../../test/sns/queue-fixture.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { simIamPolicyDocumentFactory } from "../../../iam/policy/sim-iam-policy-document.factory.js";

describe("SES event delivery", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockReturnValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** A Role that a service may assume to write to every delivery stream. */
  async function writingRole(
    simAws: SimAws,
    service: string,
    action = "firehose:PutRecordBatch",
  ): Promise<string> {
    const role = await simAws.iam().createRole(
      new CreateRoleCommand({
        RoleName: "EmailEventWriter",
        AssumeRolePolicyDocument: simIamPolicyDocumentFactory.make({
          Statement: {
            Principal: { Service: service },
            Action: "sts:AssumeRole",
          },
        }),
      }),
    );

    await simAws.iam().putRolePolicy(
      new PutRolePolicyCommand({
        RoleName: "EmailEventWriter",
        PolicyName: "WriteEmailEvents",
        PolicyDocument: simIamPolicyDocumentFactory.make({
          Statement: { Action: action, Resource: "*" },
        }),
      }),
    );

    return role.Role.Arn;
  }

  /** Why each event that was not delivered was not. */
  async function reasons(simAws: SimAws): Promise<readonly string[]> {
    await simAws.backgroundTasksComplete();

    return simAws
      .sesV2()
      .eventDeliveryFailures()
      .map(({ reason }) => reason);
  }

  it("needs the topic policy to allow SES", async () => {
    // Given a topic whose policy allows another service.
    const { simAws, ses, events } = await simSesEventQueue(
      simIamPolicyDocumentFactory.make({
        Statement: {
          Principal: { Service: "events.amazonaws.com" },
          Action: "sns:Publish",
          Resource: "*",
        },
      }),
    );

    // When a message is sent.
    const sent = await ses.sendEmail(new SendEmailCommand(simSesEventWelcome));

    // Then the send stands, and the topic hears nothing.
    assertArrayEmpty(await events());

    const failures = ses.eventDeliveryFailures();

    assertArrayLength(failures, 2);
    assertObjectMatches(failures[0], {
      configurationSetName: simSesEventSetName,
      eventDestinationName: "email-events",
      eventType: "SEND",
      messageId: sent.MessageId,
    });
    assertStringIncludes(failures[0].reason, "topic policy");
    assertArrayEmpty(await warnings(simAws));
  });

  /** What was written to the console once the background work was done. */
  async function warnings(simAws: SimAws): Promise<readonly unknown[]> {
    await simAws.backgroundTasksComplete();

    return vi.mocked(console).warn.mock.calls;
  }

  it("records and warns once about a topic that does not exist", async () => {
    // Given destinations naming a topic nobody made and an ARN with no topic.
    const { simAws, ses } = await simAwsSendingEmail();

    await simSesPublishesTo(ses, {
      SnsDestination: { TopicArn: "arn:aws:sns:us-east-1:888888888888:absent" },
    });

    // When a message is sent.
    await ses.sendEmail(new SendEmailCommand(simSesEventWelcome));

    // Then both events are recorded as lost, with one warning between them.
    const [send, delivery] = await reasons(simAws);

    assertNonNullable(send);
    assertStringIncludes(send, "absent is not a simulated SNS topic");
    assertIdentical(send, delivery);
    assertArrayLength(await warnings(simAws), 1);
  });

  it("publishes to the default event bus", async () => {
    // Given a rule that sends SES events on the default bus to a queue.
    const { simAws, ses } = await simAwsSendingEmail();
    const ruleArn = "arn:aws:events:us-east-1:888888888888:rule/email-events";
    const queue = await simSnsAdmittingQueue(simAws, "email-events", ruleArn);

    await simAws.eventBridge().putRule({
      input: {
        Name: "email-events",
        EventPattern: JSON.stringify({
          source: ["aws.ses"],
          "detail-type": ["Email Delivered"],
        }),
      },
    });
    await simAws.eventBridge().putTargets({
      input: {
        Rule: "email-events",
        Targets: [{ Id: "queue", Arn: queue.queueArn }],
      },
    });
    await simAws.sqs().setQueueAttributes({
      input: {
        QueueUrl: queue.queueUrl,
        Attributes: {
          Policy: simIamPolicyDocumentFactory.make({
            Statement: {
              Principal: { Service: "events.amazonaws.com" },
              Action: "sqs:SendMessage",
              Resource: queue.queueArn,
            },
          }),
        },
      },
    });
    await simSesPublishesTo(ses, {
      EventBridgeDestination: {
        EventBusArn: "arn:aws:events:us-east-1:888888888888:event-bus/default",
      },
    });

    // When a message is sent.
    await ses.sendEmail(new SendEmailCommand(simSesEventWelcome));

    // Then the rule matched its delivery, with the identity as the resource.
    const messages = await simSnsReceivedMessages(simAws, queue.queueUrl);

    assertArrayLength(messages, 1);
    assertObjectMatches(JSON.parse(messages[0].Body), {
      source: "aws.ses",
      "detail-type": "Email Delivered",
      resources: ["arn:aws:ses:us-east-1:888888888888:identity/example.com"],
      detail: {
        eventType: "Delivery",
        delivery: { recipients: ["someone@example.org"] },
      },
    });
  });

  it("writes to a delivery stream as the Role it is given", async () => {
    // Given a delivery stream, and a Role SES may assume to write to it.
    const { simAws, ses } = await simAwsSendingEmail();
    const { deliveryStream, bucketName } = await makeFirehoseDelivery(simAws);

    await simSesPublishesTo(ses, {
      KinesisFirehoseDestination: {
        DeliveryStreamArn: deliveryStream.arn,
        IamRoleArn: await writingRole(simAws, "ses.amazonaws.com"),
      },
    });

    // When a message is sent and the stream flushes.
    await ses.sendEmail(new SendEmailCommand(simSesEventWelcome));
    await simAws.backgroundTasksComplete();
    await simAws.clock().advanceBy({ minutes: 10 });

    // Then the bucket holds one JSON record a line.
    assertArrayEmpty(ses.eventDeliveryFailures());

    const [key] = await deliveredObjectKeys(simAws, bucketName);
    const delivered = await deliveredObjectBody(simAws, bucketName, key);
    const eventTypes = delivered
      .trimEnd()
      .split("\n")
      .map((line) => (JSON.parse(line) as { eventType: string }).eventType);

    assertArrayEquals(eventTypes, ["Send", "Delivery"]);
  });

  it("records why a delivery stream could not be written to", async () => {
    // Given one destination for each way a write can go wrong.
    const { simAws, ses } = await simAwsSendingEmail();
    const { deliveryStream } = await makeFirehoseDelivery(simAws);
    const roleArn = await writingRole(simAws, "lambda.amazonaws.com");
    const absentRole = "arn:aws:iam::888888888888:role/Absent";
    const destinations = [
      ["untrusted", deliveryStream.arn, roleArn],
      ["no-role", deliveryStream.arn, absentRole],
      ["no-stream", `${deliveryStream.arn}-absent`, roleArn],
      ["not-an-arn", "email-events", roleArn],
      [
        "data-stream",
        deliveryStream.arn
          .replace(":firehose:", ":kinesis:")
          .replace(":deliverystream/", ":stream/"),
        roleArn,
      ],
    ] as const;

    await Promise.all(
      destinations.map(async ([name, streamArn, iamRoleArn]) => {
        await ses.createConfigurationSetEventDestination({
          input: {
            ConfigurationSetName: simSesEventSetName,
            EventDestinationName: name,
            EventDestination: {
              Enabled: true,
              MatchingEventTypes: ["SEND"],
              KinesisFirehoseDestination: {
                DeliveryStreamArn: streamArn,
                IamRoleArn: iamRoleArn,
              },
            },
          },
        });
      }),
    );

    // When a message is sent.
    await ses.sendEmail(new SendEmailCommand(simSesEventWelcome));

    // Then each failure says what was wrong.
    const recorded = await reasons(simAws);

    assertArrayLength(recorded, 5);
    assertStringIncludes(recorded.join("\n"), "arn:aws:kinesis:");
    assertStringIncludes(recorded.join("\n"), "trust policy does not allow");
    assertStringIncludes(recorded.join("\n"), "not a simulated IAM role");
    assertStringIncludes(
      recorded.join("\n"),
      "-absent is not a simulated Firehose delivery stream",
    );
    assertStringIncludes(
      recorded.join("\n"),
      "email-events is not a simulated Firehose delivery stream",
    );
  });

  it("needs the Role to be allowed to write to the delivery stream", async () => {
    // Given a Role SES may assume that is allowed something else.
    const { simAws, ses } = await simAwsSendingEmail();
    const { deliveryStream } = await makeFirehoseDelivery(simAws);

    await simSesPublishesTo(ses, {
      KinesisFirehoseDestination: {
        DeliveryStreamArn: deliveryStream.arn,
        IamRoleArn: await writingRole(
          simAws,
          "ses.amazonaws.com",
          "firehose:DescribeDeliveryStream",
        ),
      },
    });

    // When a message is sent.
    await ses.sendEmail(new SendEmailCommand(simSesEventWelcome));

    // Then the write was refused by IAM, which is worth no warning.
    const [reason] = await reasons(simAws);

    assertNonNullable(reason);
    assertStringIncludes(reason, "firehose:PutRecordBatch");
    assertArrayEmpty(await warnings(simAws));
  });

  it("counts events as CloudWatch metrics with the dimensions asked for", async () => {
    // Given dimensions read from a tag, a header and the default.
    const { simAws, ses } = await simAwsSendingEmail();

    await simSesPublishesTo(ses, {
      CloudWatchDestination: {
        DimensionConfigurations: [
          {
            DimensionName: "campaign",
            DimensionValueSource: "MESSAGE_TAG",
            DefaultDimensionValue: "none",
          },
          {
            DimensionName: "X-Tenant",
            DimensionValueSource: "EMAIL_HEADER",
            DefaultDimensionValue: "shared",
          },
          {
            DimensionName: "link",
            DimensionValueSource: "LINK_TAG",
            DefaultDimensionValue: "no-link",
          },
        ],
      },
    });

    // When one message carries the tag and header, one carries neither, and
    // one has a tag value that is not a dimension value.
    await ses.sendEmail(
      new SendEmailCommand({
        ...simSesEventWelcome,
        EmailTags: [{ Name: "campaign", Value: "welcome" }],
        Content: {
          Simple: {
            ...simSesEventWelcome.Content.Simple,
            Headers: [{ Name: "x-tenant", Value: "acme" }],
          },
        },
      }),
    );
    await ses.sendEmail(new SendEmailCommand(simSesEventWelcome));
    await ses.sendEmail(
      new SendEmailCommand({
        ...simSesEventWelcome,
        Content: {
          Simple: {
            ...simSesEventWelcome.Content.Simple,
            Headers: [{ Name: "X-Tenant", Value: "acme and sons" }],
          },
        },
      }),
    );
    await simAws.backgroundTasksComplete();

    // Then the first two are metrics, and the third is dropped.
    const { Metrics } = await simAws.cloudWatch().listMetrics({
      input: { Namespace: "AWS/SES", MetricName: "Send" },
    });
    assertNonNullable(Metrics);

    const dimensions = Metrics.map(({ Dimensions }) =>
      Dimensions.map(({ Name = "", Value = "" }) => `${Name}=${Value}`)
        .toSorted((left, right) => left.localeCompare(right))
        .join(" "),
    );

    assertArrayEquals(
      dimensions.toSorted((left, right) => left.localeCompare(right)),
      [
        "campaign=none link=no-link X-Tenant=shared",
        "campaign=welcome link=no-link X-Tenant=acme",
      ],
    );
    assertArrayEmpty(await reasons(simAws));
  });
});
