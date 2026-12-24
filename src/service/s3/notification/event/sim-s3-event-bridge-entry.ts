import { jsonStringify } from "../../../../util/type-guard/json.js";
import type { SimS3NotificationEvent } from "../../bucket/notification/sim-s3-notification-event.js";
import type { SimPutEventsRequestEntry } from "../../../eventbridge/command/put-events/put-events.command.js";
import {
  simS3EventRequestId,
  simS3EventSourceIpAddress,
} from "./sim-s3-event-records.js";
import type { SimS3ObjectEvent } from "./sim-s3-object-event.js";

/**
 * The event schema version inside `detail`.
 *
 * https://docs.aws.amazon.com/AmazonS3/latest/userguide/ev-events.html
 */
const eventBridgeEventVersion = "1.3";

/**
 * What EventBridge calls an S3 event, and what the event says about its cause.
 */
interface SimS3EventBridgeKind {
  readonly detailType: string;
  readonly reason?: string;
  readonly deletionType?: string;
}

const kinds: Readonly<Record<SimS3NotificationEvent, SimS3EventBridgeKind>> = {
  "s3:ObjectCreated:Put": {
    detailType: "Object Created",
    reason: "PutObject",
  },
  "s3:ObjectCreated:Copy": {
    detailType: "Object Created",
    reason: "CopyObject",
  },
  "s3:ObjectCreated:CompleteMultipartUpload": {
    detailType: "Object Created",
    reason: "CompleteMultipartUpload",
  },
  "s3:ObjectRemoved:Delete": {
    detailType: "Object Deleted",
    reason: "DeleteObject",
    deletionType: "Permanently Deleted",
  },
  "s3:ObjectRemoved:DeleteMarkerCreated": {
    detailType: "Object Deleted",
    reason: "DeleteObject",
    deletionType: "Delete Marker Created",
  },
  "s3:ObjectTagging:Put": { detailType: "Object Tags Added" },
  "s3:ObjectTagging:Delete": { detailType: "Object Tags Deleted" },
};

/**
 * One Object event as the entry real S3 puts on an event bus.
 *
 * The `detail` differs from the `Records` document in more than its shape. The
 * key is carried as it is, where a record form-URL-encodes it, and the
 * requester is an Account id where a record carries a principal.
 */
export function simS3EventBridgeEntry(
  event: SimS3ObjectEvent,
): SimPutEventsRequestEntry {
  const kind = kinds[event.eventName];

  return {
    Source: "aws.s3",
    DetailType: kind.detailType,
    Time: event.eventTime,
    Resources: [event.bucketArn],
    Detail: jsonStringify({
      version: "0",
      "event-version": eventBridgeEventVersion,
      bucket: { name: event.bucketName },
      object: eventObject(event),
      ...(event.uploadId !== undefined && {
        "multipart-upload-event-data": { "upload-id": event.uploadId },
      }),
      "request-id": simS3EventRequestId(),
      requester: event.requester,
      "source-ip-address": simS3EventSourceIpAddress,
      ...(kind.reason !== undefined && { reason: kind.reason }),
      ...(kind.deletionType !== undefined && {
        "deletion-type": kind.deletionType,
      }),
    }),
  };
}

/**
 * The Object an event is about.
 *
 * Real S3 leaves `size` and `sequencer` out of a tagging event.
 */
function eventObject(event: SimS3ObjectEvent): Record<string, unknown> {
  const isTagging = event.eventName.startsWith("s3:ObjectTagging:");

  return {
    key: event.key,
    ...(event.size !== undefined && !isTagging && { size: event.size }),
    ...eventETag(event),
    ...(event.versionId !== undefined && { "version-id": event.versionId }),
    ...(!isTagging && { sequencer: event.sequencer }),
  };
}

/**
 * The ETag an event carries, if it carries one.
 *
 * A delete marker has the ETag of an empty Object. A permanent deletion has
 * none.
 */
function eventETag(event: SimS3ObjectEvent): { readonly etag?: string } {
  if (event.eventName === "s3:ObjectRemoved:DeleteMarkerCreated") {
    return { etag: emptyObjectETag };
  }

  return event.eTag === undefined ? {} : { etag: event.eTag };
}

/**
 * The MD5 of no bytes.
 */
const emptyObjectETag = "d41d8cd98f00b204e9800998ecf8427e";
