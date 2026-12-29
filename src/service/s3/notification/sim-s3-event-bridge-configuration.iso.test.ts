import { CreateEventBusCommand } from "@aws-sdk/client-eventbridge";
import {
  CreateBucketCommand,
  GetBucketNotificationConfigurationCommand,
  PutBucketNotificationConfigurationCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import { simIamPolicyDocumentFactory } from "../../iam/policy/sim-iam-policy-document.factory.js";
import { SimS3 } from "../sim-s3.js";

describe("Turning EventBridge on for a simulated S3 Bucket", () => {
  /**
   * Make a Bucket with EventBridge turned on.
   */
  async function bucketWithEventBridge(simAws: SimAws): Promise<string> {
    const bucket = `uploads-${faker.string.uuid()}`;

    await simAws.s3().createBucket(new CreateBucketCommand({ Bucket: bucket }));
    await simAws.s3().putBucketNotificationConfiguration(
      new PutBucketNotificationConfigurationCommand({
        Bucket: bucket,
        NotificationConfiguration: { EventBridgeConfiguration: {} },
      }),
    );

    return bucket;
  }

  it("uses the bus in the Bucket's own Region", async () => {
    // Given a Bucket in another Region with EventBridge on.
    const simAws = new SimAws();
    const scope = simAws.accountRegionScope(
      simAws.defaultAccountId,
      "eu-west-2",
    );
    const bucket = `uploads-${faker.string.uuid()}`;
    await scope.s3().createBucket(new CreateBucketCommand({ Bucket: bucket }));
    await scope.s3().putBucketNotificationConfiguration(
      new PutBucketNotificationConfigurationCommand({
        Bucket: bucket,
        NotificationConfiguration: { EventBridgeConfiguration: {} },
      }),
    );
    await scope
      .eventBridge()
      .createEventBus(new CreateEventBusCommand({ Name: "orders" }));

    // When an Object is stored in it.
    await scope
      .s3()
      .putObject(
        new PutObjectCommand({ Bucket: bucket, Key: "a", Body: "one" }),
      );
    await simAws.backgroundTasksComplete();

    // Then that Region's default bus has the event, and no other bus does.
    assertArrayLength(scope.eventBridge().eventsOn("default"), 1);
    assertArrayEmpty(scope.eventBridge().eventsOn("orders"));
    assertArrayEmpty(simAws.eventBridge().eventsOn("default"));
  });

  it("needs no events:PutEvents from whoever wrote the Object", async () => {
    // Given a Bucket with EventBridge on.
    const simAws = new SimAws();
    const bucket = await bucketWithEventBridge(simAws);
    const { Role } = await simAws.iam().createRole({
      input: {
        RoleName: "writer",
        AssumeRolePolicyDocument: simIamPolicyDocumentFactory.make({
          Statement: {
            Principal: { Service: "lambda.amazonaws.com" },
            Action: "sts:AssumeRole",
          },
        }),
      },
    });

    // And a Role allowed to write to it and to do nothing else.
    await simAws.iam().putRolePolicy({
      input: {
        RoleName: "writer",
        PolicyName: "write",
        PolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: {
            Effect: "Allow",
            Action: "s3:PutObject",
            Resource: `arn:aws:s3:::${bucket}/*`,
          },
        }),
      },
    });

    // When code running as the Role stores an Object.
    await simAws.runAs({ kind: "arn", arn: Role.Arn }, async () => {
      await simAws
        .s3()
        .putObject(
          new PutObjectCommand({ Bucket: bucket, Key: "a", Body: "one" }),
        );
      await simAws.backgroundTasksComplete();
    });

    // Then the event arrives, naming the Role's Account as the requester.
    const [event] = simAws.eventBridge().eventsOn("default");
    assertIdentical(event?.detail["requester"], simAws.defaultAccountId);
    assertArrayEmpty(simAws.s3().getNotificationDeliveryFailures());
  });

  it("is turned off by a configuration that leaves it out", async () => {
    // Given a Bucket with EventBridge on, which reads back as being on.
    const simAws = new SimAws();
    const bucket = await bucketWithEventBridge(simAws);
    const read = new GetBucketNotificationConfigurationCommand({
      Bucket: bucket,
    });
    const on = await simAws.s3().getBucketNotificationConfiguration(read);
    assertObjectEquals(on.EventBridgeConfiguration, {});

    // When the configuration is replaced with an empty one.
    await simAws.s3().putBucketNotificationConfiguration(
      new PutBucketNotificationConfigurationCommand({
        Bucket: bucket,
        NotificationConfiguration: {},
      }),
    );
    await simAws
      .s3()
      .putObject(
        new PutObjectCommand({ Bucket: bucket, Key: "a", Body: "one" }),
      );
    await simAws.backgroundTasksComplete();

    // Then nothing is sent, and it reads back as being off.
    assertArrayEmpty(simAws.eventBridge().eventsOn("default"));
    const off = await simAws.s3().getBucketNotificationConfiguration(read);
    assertUndefined(off.EventBridgeConfiguration);
  });

  it("is refused on a simulated S3 built on its own", async () => {
    // Given a simulated S3 with no other services beside it.
    const simS3 = new SimS3();
    await simS3.createBucket(new CreateBucketCommand({ Bucket: "uploads" }));

    // When EventBridge is turned on.
    const error = await assertThrowsErrorAsync(async () =>
      simS3.putBucketNotificationConfiguration(
        new PutBucketNotificationConfigurationCommand({
          Bucket: "uploads",
          NotificationConfiguration: { EventBridgeConfiguration: {} },
        }),
      ),
    );

    // Then it says there is nothing to send to.
    assertStringIncludes(error.message, "constructed on its own");
  });
});
