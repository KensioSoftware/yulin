import { GetObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertStringIncludes,
  assertStringNotIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { faker } from "@faker-js/faker/locale/en";
import { describe, it } from "vitest";

import { makeFirehoseDelivery } from "../../../../../test/firehose/firehose-delivery-fixture.js";
import {
  simLogsSubscribedGroupName as logGroupName,
  simLogsSubscribedStreamName as logStreamName,
  simLogsWithTracker,
  simLogsWriteLines,
} from "../../../../../test/logs/subscription-fixture.js";
import {
  simLogsStreamedDocument,
  simLogsStreamedRecords,
  simLogsSubscriptionRoleFactory,
} from "../../../../../test/logs/subscription-stream-fixture.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { simKinesisStreamFactory } from "../../../kinesis/stream/sim-kinesis-stream.factory.js";
import { simS3BodyToBuffer } from "../../../s3/storage/s3-body-buffer.js";

describe("A CloudWatch Logs subscription filter delivering to a stream", () => {
  /**
   * Put a filter that wants every event on the subscribed group.
   */
  async function subscribe(
    simAws: SimAws,
    destination: {
      readonly destinationArn: string;
      readonly roleArn?: string;
      readonly distribution?: string;
    },
  ): Promise<void> {
    await simAws.logs().putSubscriptionFilter({
      input: {
        logGroupName,
        filterName: "to-stream",
        filterPattern: "",
        ...destination,
      },
    });
  }

  it("puts the gzipped document on a Kinesis stream", async () => {
    // Given a log group subscribed to a stream through a role.
    const { simAws } = await simLogsWithTracker();
    const streamName = `orders-${faker.string.uuid()}`;
    const { arn } = await simKinesisStreamFactory.make({ streamName }, simAws);
    const roleArn = await simLogsSubscriptionRoleFactory.make(
      { resource: arn },
      simAws,
    );

    await subscribe(simAws, { destinationArn: arn, roleArn });

    // When two lines are written.
    await simLogsWriteLines(simAws, ["order placed", "order paid"]);

    // Then the stream holds one record with both, on the shard the log stream
    // hashes to, and nothing was written when the filter was put.
    const records = await simLogsStreamedRecords(simAws, streamName);

    assertArrayLength(records, 1);
    assertIdentical(records[0].partitionKey, logStreamName);
    assertIdentical(records[0].document.messageType, "DATA_MESSAGE");
    assertIdentical(records[0].document.logGroup, logGroupName);
    assertArrayEquals(records[0].document.subscriptionFilters, ["to-stream"]);
    assertArrayEquals(
      records[0].document.logEvents.map((event) => event.message),
      ["order placed", "order paid"],
    );
  });

  it("puts the gzipped document on a Firehose stream", async () => {
    // Given a log group subscribed to a delivery stream that writes to S3.
    const { simAws } = await simLogsWithTracker();
    const { deliveryStream, bucketName } = await makeFirehoseDelivery(simAws);

    await subscribe(simAws, {
      destinationArn: deliveryStream.arn,
      roleArn: await simLogsSubscriptionRoleFactory.make(
        { action: "firehose:PutRecord" },
        simAws,
      ),
    });

    // When a line is written and the delivery stream's buffer interval passes.
    await simLogsWriteLines(simAws, ["order placed"]);
    await simAws.clock().advanceBy({ minutes: 2 });
    await simAws.backgroundTasksComplete();

    // Then the object in the Bucket is the gzipped document.
    const { Contents } = await simAws
      .s3()
      .listObjectsV2(new ListObjectsV2Command({ Bucket: bucketName }));
    const { Body } = await simAws.s3().getObject(
      new GetObjectCommand({
        Bucket: bucketName,
        Key: Contents?.at(0)?.Key ?? "",
      }),
    );
    assertNonNullable(Body);

    const document = simLogsStreamedDocument(await simS3BodyToBuffer(Body));

    assertArrayEquals(
      document.logEvents.map((event) => event.message),
      ["order placed"],
    );
  });

  it.each([
    ["the regional principal", { trusted: "logs.us-east-1.amazonaws.com" }],
    [
      "the condition the user guide gives",
      {
        condition: {
          StringLike: { "aws:SourceArn": "arn:aws:logs:us-east-1:*:*" },
        },
      },
    ],
  ])("assumes a role trusting %s", async (_, trust) => {
    // Given a role written that way.
    const { simAws } = await simLogsWithTracker();
    const { arn } = await simKinesisStreamFactory.make({}, simAws);

    // When a filter names it.
    await subscribe(simAws, {
      destinationArn: arn,
      roleArn: await simLogsSubscriptionRoleFactory.make(trust, simAws),
    });
    await simLogsWriteLines(simAws, ["order placed"]);

    // Then the event reaches the stream.
    assertArrayEmpty(simAws.logs().subscriptionFailures);
    assertArrayLength(await simLogsStreamedRecords(simAws, "orders"), 1);
  });

  it.each([
    [
      "one that does not trust CloudWatch Logs",
      { trusted: "lambda.amazonaws.com" },
      "trust policy does not allow logs.amazonaws.com",
    ],
    [
      "one that may not write to the stream",
      { action: "kinesis:GetRecords" },
      "not allowed to kinesis:PutRecord",
    ],
  ])("refuses a role that is %s", async (_, role, reason) => {
    // Given a stream and a role that cannot reach it.
    const { simAws } = await simLogsWithTracker();
    const { arn } = await simKinesisStreamFactory.make({}, simAws);
    const roleArn = await simLogsSubscriptionRoleFactory.make(role, simAws);

    // When a filter names both.
    const error = await assertThrowsErrorAsync(async () => {
      await subscribe(simAws, { destinationArn: arn, roleArn });
    });

    // Then it is refused where the filter is put.
    assertIdentical(error.name, "InvalidParameterException");
    assertStringIncludes(error.message, reason);
  });

  it("refuses a role that is not there", async () => {
    // Given a stream, and the ARN of a role nobody made.
    const { simAws } = await simLogsWithTracker();
    const { arn } = await simKinesisStreamFactory.make({}, simAws);

    // When a filter names the role.
    const error = await assertThrowsErrorAsync(async () => {
      await subscribe(simAws, {
        destinationArn: arn,
        roleArn: `arn:aws:iam::${simAws.defaultAccountId}:role/Nobody`,
      });
    });

    // Then it is refused.
    assertStringIncludes(error.message, "not a simulated IAM role");
  });

  it("refuses a stream with no role", async () => {
    // Given a stream.
    const { simAws } = await simLogsWithTracker();
    const { arn } = await simKinesisStreamFactory.make({}, simAws);

    // When a filter names it and no role.
    const error = await assertThrowsErrorAsync(async () => {
      await subscribe(simAws, { destinationArn: arn });
    });

    // Then it is refused, because a stream has no resource policy naming
    // CloudWatch Logs to fall back on.
    assertIdentical(error.name, "InvalidParameterException");
    assertStringIncludes(error.message, "without roleArn");
  });

  it.each(["kinesis:%:stream/missing", "firehose:%:deliverystream/missing"])(
    "refuses %s, which is not there",
    async (resource) => {
      // Given a role that could reach the stream if there were one.
      const { simAws } = await simLogsWithTracker();
      const roleArn = await simLogsSubscriptionRoleFactory.make({}, simAws);
      const scope = `${simAws.defaultRegionName}:${simAws.defaultAccountId}`;

      // When a filter names it.
      const error = await assertThrowsErrorAsync(async () => {
        await subscribe(simAws, {
          destinationArn: `arn:aws:${resource.split("%").join(scope)}`,
          roleArn,
        });
      });

      // Then it is refused.
      assertIdentical(error.name, "InvalidParameterException");
      assertStringIncludes(error.message, "no such stream");
    },
  );

  it.each(["kinesis:%:deliverystream/orders", "firehose:%:stream/orders"])(
    "refuses %s, whose resource type is the other service's",
    async (resource) => {
      // Given a stream of that name, and a role that may write to anything.
      const { simAws } = await simLogsWithTracker();
      const roleArn = await simLogsSubscriptionRoleFactory.make({}, simAws);
      const scope = `${simAws.defaultRegionName}:${simAws.defaultAccountId}`;

      await simKinesisStreamFactory.make({}, simAws);

      // When a filter names it by the wrong kind of ARN.
      const error = await assertThrowsErrorAsync(async () => {
        await subscribe(simAws, {
          destinationArn: `arn:aws:${resource.split("%").join(scope)}`,
          roleArn,
        });
      });

      // Then it is refused as no destination of any kind.
      assertIdentical(error.name, "UnsupportedOperationException");
      assertStringNotIncludes(error.message, "no such stream");
    },
  );

  it("refuses a caller that may not pass the role", async () => {
    // Given a caller allowed to put filters and nothing else.
    const { simAws } = await simLogsWithTracker();
    const { arn } = await simKinesisStreamFactory.make({}, simAws);
    const roleArn = await simLogsSubscriptionRoleFactory.make({}, simAws);
    const callerArn = await simLogsSubscriptionRoleFactory.make(
      { action: "logs:PutSubscriptionFilter" },
      simAws,
    );

    // When it puts a filter naming the role.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.logs().putSubscriptionFilter(
          {
            input: {
              logGroupName,
              filterName: "to-stream",
              filterPattern: "",
              destinationArn: arn,
              roleArn,
            },
          },
          { caller: { kind: "arn", arn: callerArn } },
        ),
    );

    // Then IAM refuses it by the action it lacks.
    assertStringIncludes(error.message, "iam:PassRole");
  });

  it("refuses a distribution that is neither of the two", async () => {
    // Given a stream.
    const { simAws } = await simLogsWithTracker();
    const { arn } = await simKinesisStreamFactory.make({}, simAws);

    // When a filter asks for a distribution there is none of.
    const error = await assertThrowsErrorAsync(async () => {
      await subscribe(simAws, { destinationArn: arn, distribution: "Even" });
    });

    // Then it is refused with the two there are.
    assertStringIncludes(error.message, "[Random, ByLogStream]");
  });

  it("stops delivering once the role's permission is taken away", async () => {
    // Given a working subscription.
    const { simAws } = await simLogsWithTracker();
    const { arn } = await simKinesisStreamFactory.make({}, simAws);
    const roleName = "logs-to-orders";
    const roleArn = await simLogsSubscriptionRoleFactory.make(
      { roleName },
      simAws,
    );

    await subscribe(simAws, { destinationArn: arn, roleArn });

    // When the role loses its policy and the group is written to.
    await simAws.iam().deleteRolePolicy({
      input: { RoleName: roleName, PolicyName: "WriteToStream" },
    });
    await simLogsWriteLines(simAws, ["order placed"]);

    // Then the failure is recorded, and nothing reached the stream.
    const [failure] = simAws.logs().subscriptionFailures;

    assertStringIncludes(failure?.reason ?? "", "kinesis:PutRecord");
    assertStringNotIncludes(failure?.reason ?? "", "trust policy");
    assertArrayEmpty(await simLogsStreamedRecords(simAws, "orders"));
  });
});
