import { PutRuleCommand, PutTargetsCommand } from "@aws-sdk/client-eventbridge";
import {
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectTaggingCommand,
  PutBucketNotificationConfigurationCommand,
  PutBucketVersioningCommand,
  PutObjectCommand,
  PutObjectTaggingCommand,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import {
  CreateQueueCommand,
  ReceiveMessageCommand,
  SetQueueAttributesCommand,
} from "@aws-sdk/client-sqs";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertObjectEquals,
  assertStringIncludes,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import type { SimEventBridgeEvent } from "../../eventbridge/event/sim-event-bridge-event.js";
import { simIamPolicyDocumentFactory } from "../../iam/policy/sim-iam-policy-document.factory.js";

describe("Sending simulated S3 events to EventBridge", () => {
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

  /**
   * The last event the default bus received, and its detail without the
   * request id, which is generated.
   */
  async function lastEvent(simAws: SimAws): Promise<{
    readonly event: SimEventBridgeEvent;
    readonly detail: Record<string, unknown>;
  }> {
    await simAws.backgroundTasksComplete();
    const event = simAws.eventBridge().eventsOn("default").at(-1);
    assertNonNullable(event);
    const { "request-id": requestId, ...detail } = event.detail;
    assertNonNullable(requestId);

    return { event, detail };
  }

  it("puts an Object Created event on the default bus", async () => {
    // Given a Bucket with EventBridge on, in a simulation whose clock is held.
    const simAws = new SimAws();
    const now = new Date("2026-03-01T09:00:00.000Z");
    simAws.clock().freeze();
    await simAws.clock().setTo(now);
    const bucket = await bucketWithEventBridge(simAws);

    // When an Object is stored under a key a record would have to encode.
    await simAws.s3().putObject(
      new PutObjectCommand({
        Bucket: bucket,
        Key: "raw/red flower.jpg",
        Body: "hello",
      }),
    );

    // Then the bus receives the event AWS documents, with the key as it is.
    const { event, detail } = await lastEvent(simAws);
    assertIdentical(event.source, "aws.s3");
    assertIdentical(event.detailType, "Object Created");
    assertIdentical(event.account, simAws.defaultAccountId);
    assertIdentical(event.region, simAws.defaultRegionName);
    assertIdentical(event.time.getTime(), now.getTime());
    assertObjectEquals(event.resources, [`arn:aws:s3:::${bucket}`]);
    const object = detail["object"] as Record<string, unknown>;
    assertObjectEquals(detail, {
      version: "0",
      "event-version": "1.3",
      bucket: { name: bucket },
      object: {
        key: "raw/red flower.jpg",
        size: 5,
        etag: "5d41402abc4b2a76b9719d911017c592",
        sequencer: object["sequencer"],
      },
      requester: simAws.defaultAccountId,
      "source-ip-address": "127.0.0.1",
      reason: "PutObject",
    });
    assertNonNullable(object["sequencer"]);
  });

  it("delivers to the target of a rule matching the event", async () => {
    // Given a rule sending one Bucket's JPEG uploads to a queue.
    const simAws = new SimAws();
    const bucket = await bucketWithEventBridge(simAws);
    const { QueueUrl } = await simAws
      .sqs()
      .createQueue(new CreateQueueCommand({ QueueName: "uploads" }));
    const queueArn = `arn:aws:sqs:${simAws.defaultRegionName}:${simAws.defaultAccountId}:uploads`;
    await simAws.sqs().setQueueAttributes(
      new SetQueueAttributesCommand({
        QueueUrl,
        Attributes: {
          Policy: simIamPolicyDocumentFactory.make({
            Statement: {
              Principal: { Service: "events.amazonaws.com" },
              Action: "sqs:SendMessage",
              Resource: queueArn,
            },
          }),
        },
      }),
    );
    await simAws.eventBridge().putRule(
      new PutRuleCommand({
        Name: "jpeg-uploads",
        EventPattern: JSON.stringify({
          source: ["aws.s3"],
          "detail-type": ["Object Created"],
          detail: {
            bucket: { name: [bucket] },
            object: { key: [{ suffix: ".jpg" }] },
          },
        }),
      }),
    );
    await simAws.eventBridge().putTargets(
      new PutTargetsCommand({
        Rule: "jpeg-uploads",
        Targets: [{ Id: "queue", Arn: queueArn }],
      }),
    );

    // When one Object matches and another does not.
    await Promise.all(
      ["cat.jpg", "cat.txt"].map(async (Key) =>
        simAws
          .s3()
          .putObject(
            new PutObjectCommand({ Bucket: bucket, Key, Body: "cat" }),
          ),
      ),
    );
    await simAws.backgroundTasksComplete();

    // Then only the match is on the queue.
    const { Messages = [] } = await simAws
      .sqs()
      .receiveMessage(
        new ReceiveMessageCommand({ QueueUrl, MaxNumberOfMessages: 10 }),
      );
    assertArrayLength(Messages, 1);
    assertStringIncludes(Messages[0].Body, "cat.jpg");
  });

  it("names the operation that created the Object", async () => {
    // Given an Object in a Bucket with EventBridge on.
    const simAws = new SimAws();
    const bucket = await bucketWithEventBridge(simAws);
    await simAws
      .s3()
      .putObject(
        new PutObjectCommand({ Bucket: bucket, Key: "a", Body: "one" }),
      );

    // When it is copied.
    await simAws.s3().copyObject(
      new CopyObjectCommand({
        Bucket: bucket,
        Key: "b",
        CopySource: `${bucket}/a`,
      }),
    );

    // Then the event's reason is the copy.
    const copied = await lastEvent(simAws);
    assertIdentical(copied.event.detailType, "Object Created");
    assertIdentical(copied.detail["reason"], "CopyObject");

    // When another is uploaded in parts.
    const { UploadId } = await simAws
      .s3()
      .createMultipartUpload(
        new CreateMultipartUploadCommand({ Bucket: bucket, Key: "c" }),
      );
    const { ETag } = await simAws.s3().uploadPart(
      new UploadPartCommand({
        Bucket: bucket,
        Key: "c",
        UploadId,
        PartNumber: 1,
        Body: "part",
      }),
    );
    await simAws.s3().completeMultipartUpload(
      new CompleteMultipartUploadCommand({
        Bucket: bucket,
        Key: "c",
        UploadId,
        MultipartUpload: { Parts: [{ PartNumber: 1, ETag }] },
      }),
    );

    // Then the event names the completion and the upload.
    const completed = await lastEvent(simAws);
    assertIdentical(completed.detail["reason"], "CompleteMultipartUpload");
    assertObjectEquals(completed.detail["multipart-upload-event-data"], {
      "upload-id": UploadId,
    });
  });

  it("tells a permanent deletion from a delete marker", async () => {
    // Given an Object in a Bucket keeping no versions.
    const simAws = new SimAws();
    const bucket = await bucketWithEventBridge(simAws);
    const put = new PutObjectCommand({ Bucket: bucket, Key: "a", Body: "one" });
    const remove = new DeleteObjectCommand({ Bucket: bucket, Key: "a" });
    await simAws.s3().putObject(put);

    // When it is deleted.
    await simAws.s3().deleteObject(remove);

    // Then the deletion is permanent and describes no bytes.
    const deleted = await lastEvent(simAws);
    assertIdentical(deleted.event.detailType, "Object Deleted");
    assertIdentical(deleted.detail["reason"], "DeleteObject");
    assertIdentical(deleted.detail["deletion-type"], "Permanently Deleted");
    const gone = deleted.detail["object"] as Record<string, unknown>;
    assertUndefined(gone["etag"]);
    assertUndefined(gone["size"]);

    // When the Bucket keeps versions and the Object is stored and deleted.
    await simAws.s3().putBucketVersioning(
      new PutBucketVersioningCommand({
        Bucket: bucket,
        VersioningConfiguration: { Status: "Enabled" },
      }),
    );
    await simAws.s3().putObject(put);
    const { VersionId } = await simAws.s3().deleteObject(remove);

    // Then the event is about the marker, which has an empty Object's ETag.
    const marked = await lastEvent(simAws);
    assertIdentical(marked.detail["deletion-type"], "Delete Marker Created");
    const marker = marked.detail["object"] as Record<string, unknown>;
    assertIdentical(marker["version-id"], VersionId);
    assertIdentical(marker["etag"], "d41d8cd98f00b204e9800998ecf8427e");
  });

  it("sends the tagging events", async () => {
    // Given an Object in a Bucket with EventBridge on.
    const simAws = new SimAws();
    const bucket = await bucketWithEventBridge(simAws);
    await simAws
      .s3()
      .putObject(
        new PutObjectCommand({ Bucket: bucket, Key: "a", Body: "hello" }),
      );

    // When it is tagged.
    await simAws.s3().putObjectTagging(
      new PutObjectTaggingCommand({
        Bucket: bucket,
        Key: "a",
        Tagging: { TagSet: [{ Key: "status", Value: "ready" }] },
      }),
    );

    // Then the event identifies the Object and gives no reason.
    const tagged = await lastEvent(simAws);
    assertIdentical(tagged.event.detailType, "Object Tags Added");
    assertObjectEquals(tagged.detail["object"], {
      key: "a",
      etag: "5d41402abc4b2a76b9719d911017c592",
    });
    assertUndefined(tagged.detail["reason"]);

    // When the tags are removed, the other event arrives.
    await simAws
      .s3()
      .deleteObjectTagging(
        new DeleteObjectTaggingCommand({ Bucket: bucket, Key: "a" }),
      );
    const untagged = await lastEvent(simAws);
    assertIdentical(untagged.event.detailType, "Object Tags Deleted");
  });
});
