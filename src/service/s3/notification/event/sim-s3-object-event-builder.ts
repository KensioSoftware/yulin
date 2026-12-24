import type { SimClock } from "../../../../util/clock/sim-clock.js";
import type { SimAwsResolvedCaller } from "../../../aws/caller/sim-aws-caller-resolver.js";
import type { SimS3NotificationEvent } from "../../bucket/notification/sim-s3-notification-event.js";
import { simS3BucketArn } from "../../bucket/sim-s3-bucket-arn.js";
import type { SimS3Bucket } from "../../bucket/sim-s3-bucket.js";
import type { SimS3Object } from "../../object/s3-object.js";
import { SimS3ObjectSequencers } from "../sim-s3-object-sequencers.js";
import {
  simS3EventPrincipalId,
  simS3EventRequester,
} from "./sim-s3-event-principal.js";
import { SimS3ObjectEvent } from "./sim-s3-object-event.js";

/**
 * An Object a command has just written, in whatever sense.
 *
 * Storing the bytes and retagging them are both writes to an Object that
 * exists, so both events describe the same thing: the Object as it now stands.
 * The event name is what tells the two apart.
 */
interface SimS3WrittenObjectInput<Event extends SimS3NotificationEvent> {
  readonly bucket: SimS3Bucket;
  readonly object: SimS3Object;
  readonly caller: SimAwsResolvedCaller;
  readonly eventName: Event;
  /** The version the write was given, on a Bucket keeping versions. */
  readonly versionId?: string | undefined;
}

/**
 * An Object a command has just stored.
 *
 * The event name says how the Object came to be there, which real S3
 * distinguishes: an Object assembled from parts arrives as
 * `s3:ObjectCreated:CompleteMultipartUpload` rather than as a Put.
 */
export interface SimS3ObjectCreatedInput extends SimS3WrittenObjectInput<SimS3ObjectCreatedEvent> {
  /** The multipart upload the Object was assembled by, if it was. */
  readonly uploadId?: string | undefined;
}

/**
 * An Object whose tags a command has just replaced.
 */
export type SimS3ObjectTaggedInput =
  SimS3WrittenObjectInput<SimS3ObjectTaggingEvent>;

/**
 * The ways an Object can be created that simulated S3 raises an event for.
 */
export type SimS3ObjectCreatedEvent = Extract<
  SimS3NotificationEvent,
  `s3:ObjectCreated:${string}`
>;

/**
 * The ways an Object's tags can change that simulated S3 raises an event for.
 */
type SimS3ObjectTaggingEvent = Extract<
  SimS3NotificationEvent,
  `s3:ObjectTagging:${string}`
>;

/**
 * The ways an Object can be removed that simulated S3 raises an event for.
 */
export type SimS3ObjectRemovedEvent = Extract<
  SimS3NotificationEvent,
  `s3:ObjectRemoved:${string}`
>;

/**
 * An Object key a command has just removed.
 */
export interface SimS3ObjectRemovedInput {
  readonly bucket: SimS3Bucket;
  readonly key: string;
  readonly caller: SimAwsResolvedCaller;
  /**
   * How the key came to be removed, which real S3 distinguishes. A delete on a
   * versioned Bucket hides the Object behind a marker and arrives as
   * `s3:ObjectRemoved:DeleteMarkerCreated` rather than as a Delete.
   */
  readonly eventName: SimS3ObjectRemovedEvent;
  /** The version removed, or the marker written, on a Bucket keeping versions. */
  readonly versionId?: string | undefined;
}

/**
 * Something that happened to an Object, before any Bucket configuration has
 * been consulted about it.
 */
export interface SimS3RaisedObjectEvent {
  readonly bucket: SimS3Bucket;
  readonly eventName: SimS3NotificationEvent;
  readonly key: string;
  readonly caller: SimAwsResolvedCaller;
  readonly size?: number | undefined;
  readonly eTag?: string | undefined;
  readonly versionId?: string | undefined;
  readonly uploadId?: string | undefined;
}

interface SimS3ObjectEventBuilderProperties {
  readonly clock: SimClock;
}

/**
 * Turns something that happened to an Object into the event a destination is
 * offered.
 *
 * The sequence numbers live here because they belong to the event rather than
 * to any destination: every destination configured for one event gets the same
 * one, and a later event on the same key gets a greater one.
 */
export class SimS3ObjectEventBuilder {
  private readonly clock: SimClock;
  private readonly sequencers = new SimS3ObjectSequencers();

  constructor(properties: SimS3ObjectEventBuilderProperties) {
    this.clock = properties.clock;
  }

  /**
   * Build the event for an Object that was stored, which carries the Object's
   * size and ETag.
   */
  forCreated(input: SimS3ObjectCreatedInput): SimS3ObjectEvent {
    return this.forWritten(input, input.uploadId);
  }

  /**
   * Build the event for an Object whose tags were replaced, which carries the
   * same size and ETag a creation does.
   *
   * Real S3 describes the Object the tags now sit on, and tagging changes
   * neither of those, so a tagging record and the creation record before it
   * report the same bytes.
   */
  forTagged(input: SimS3ObjectTaggedInput): SimS3ObjectEvent {
    return this.forWritten(input);
  }

  /**
   * Build the event for an Object that was removed, which carries neither size
   * nor ETag, because the Object they described is gone.
   */
  forRemoved(input: SimS3ObjectRemovedInput): SimS3ObjectEvent {
    return this.build({
      bucket: input.bucket,
      eventName: input.eventName,
      key: input.key,
      caller: input.caller,
      versionId: input.versionId,
    });
  }

  private forWritten(
    input: SimS3WrittenObjectInput<SimS3NotificationEvent>,
    uploadId?: string,
  ): SimS3ObjectEvent {
    return this.build({
      bucket: input.bucket,
      eventName: input.eventName,
      key: input.object.key,
      caller: input.caller,
      size: input.object.body.length,
      eTag: input.object.etag,
      versionId: input.versionId,
      uploadId,
    });
  }

  private build(raised: SimS3RaisedObjectEvent): SimS3ObjectEvent {
    const scope = raised.bucket.getAccountRegionScope();
    const bucketName = raised.bucket.bucketName;

    return new SimS3ObjectEvent({
      eventName: raised.eventName,
      // The simulation's own clock, so a frozen clock produces a fixed time.
      eventTime: this.clock.now(),
      bucketName,
      bucketArn: simS3BucketArn(bucketName),
      regionName: scope.regionName,
      ownerAccountId: scope.accountId,
      principalId: simS3EventPrincipalId(raised.caller),
      requester: simS3EventRequester(raised.caller),
      key: raised.key,
      sequencer: this.sequencers.next(bucketName, raised.key),
      size: raised.size,
      eTag: raised.eTag,
      versionId: raised.versionId,
      uploadId: raised.uploadId,
    });
  }
}
