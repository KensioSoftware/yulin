import {
  type BackgroundScheduler,
  BackgroundTasks,
} from "../../../../util/background/background.js";
import { assertDefined } from "../../../../util/type-guard/defined.js";
import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimAwsResolvedCaller } from "../../../aws/caller/sim-aws-caller-resolver.js";
import {
  SimIamAllowAllAuth,
  type SimIamInterServiceAuthZ,
} from "../../../iam/authorize/sim-iam-inter-service-auth-z.js";
import type {
  SimS3Bucket,
  SimS3BucketName,
} from "../../bucket/sim-s3-bucket.js";
import type { SimS3TaggableObject } from "../../bucket/tagging/sim-s3-taggable-object.js";
import type { SimS3ObjectTaggedInput } from "../../notification/event/sim-s3-object-event-builder.js";
import type { SimS3ObjectNotifier } from "../../notification/sim-s3-object-notifier.js";
import type { SimS3ObjectTagSet } from "../../object/s3-object-tags.js";
import {
  simS3RequestTagConditions,
  simS3StoredTagConditions,
} from "../authorize/sim-s3-tag-conditions.js";
import { simS3HoldLookup } from "../object/sim-s3-held-lookup.js";
import { requireSimS3Bucket } from "../require-sim-s3-bucket.js";
import type { SimS3RequestOptions } from "../sim-s3-request-options.js";
import {
  type SimS3ObjectTaggingAction,
  SimS3ObjectTaggingAuthorizer,
} from "./sim-s3-object-tagging-authorizer.js";

export interface SimS3ObjectTaggingAccessProperties {
  readonly buckets: Map<SimS3BucketName, SimS3Bucket>;
  readonly iam?: SimIamInterServiceAuthZ;
  readonly background?: BackgroundScheduler;
  readonly notifications: SimS3ObjectNotifier;
}

/**
 * The members every tagging request states, alongside the IAM action it is
 * granted by and the command name to report a missing member against.
 */
export interface SimS3TaggingRequest {
  readonly commandName: string;
  readonly action: SimS3ObjectTaggingAction;
  /** The tags the request puts on the Object, where it puts any. */
  readonly tags?: SimS3ObjectTagSet;
  readonly input: {
    readonly Bucket?: string | undefined;
    readonly Key?: string | undefined;
    readonly VersionId?: string | undefined;
  };
}

/** A request that changes the tags on an Object. */
export interface SimS3RetaggingRequest extends SimS3TaggingRequest {
  /** The whole tag set the Object is left with. */
  readonly tags: SimS3ObjectTagSet;
  readonly eventName: SimS3ObjectTaggedInput["eventName"];
}

/** What S3 answers a change to an Object's tags with. */
interface SimS3RetaggedOutput {
  readonly VersionId?: string;
  readonly $metadata: SimResponseMetadata;
}

/** The Bucket and key a tagging request names. */
interface SimS3TaggingTarget {
  readonly bucket: SimS3Bucket;
  readonly key: string;
}

/** The Object a tagging request names, once the caller has been allowed. */
interface SimS3ReachedObject {
  readonly taggable: SimS3TaggableObject;
  readonly caller: SimAwsResolvedCaller;
}

/**
 * Getting at the tags on an Object, with permission.
 *
 * The three tagging operations share the whole of their preamble: read the
 * Bucket and key the request has to state, find the Bucket or answer
 * NoSuchBucket, let the background scheduler order the request, authorize it
 * under the action that operation is granted by, and find the Object or the
 * version it names. Holding that here leaves each handler with the one thing it
 * actually does to the tags.
 */
export class SimS3ObjectTaggingAccess {
  private readonly notifications: SimS3ObjectNotifier;
  private readonly buckets: Map<SimS3BucketName, SimS3Bucket>;
  private readonly authorizer: SimS3ObjectTaggingAuthorizer;
  private readonly background: BackgroundScheduler;

  constructor(properties: SimS3ObjectTaggingAccessProperties) {
    const {
      buckets,
      iam = new SimIamAllowAllAuth(),
      background = new BackgroundTasks(),
    } = properties;

    this.buckets = buckets;
    this.authorizer = new SimS3ObjectTaggingAuthorizer({ iam });
    this.background = background;
    this.notifications = properties.notifications;
  }

  /**
   * Find and authorize the Object a request reading tags names.
   */
  async reach(
    request: SimS3TaggingRequest,
    options?: SimS3RequestOptions,
  ): Promise<SimS3TaggableObject> {
    const target = await this.target(request);
    const { taggable } = await this.authorized(target, request, options);

    return taggable;
  }

  /**
   * Put a tag set on the Object a request names, and announce the change.
   *
   * The request takes its turn among the writes to the key. No other write
   * lands between the decision on the Object's tags and the change to them.
   */
  async retag(
    request: SimS3RetaggingRequest,
    options?: SimS3RequestOptions,
  ): Promise<SimS3RetaggedOutput> {
    const target = await this.target(request);
    const { bucket, key } = target;

    const { object, caller, versionId } = await bucket.writeKey(
      key,
      async () => {
        const reached = await this.authorized(target, request, options);

        return {
          object: await reached.taggable.retag(request.tags),
          caller: reached.caller,
          versionId: reached.taggable.versionId,
        };
      },
    );

    this.notifications.objectTagged({
      bucket,
      object,
      caller,
      eventName: request.eventName,
      versionId,
    });

    return {
      ...(versionId !== undefined && { VersionId: versionId }),
      $metadata: {},
    };
  }

  /**
   * Read the Bucket and key a request has to state.
   *
   * The Bucket is looked up before authorization so a request against a Bucket
   * that is not there keeps S3's error.
   */
  private async target(
    request: SimS3TaggingRequest,
  ): Promise<SimS3TaggingTarget> {
    const { Bucket, Key } = request.input;
    assertDefined(Bucket, `${request.commandName}.input.Bucket`);
    assertDefined(Key, `${request.commandName}.input.Key`);

    const bucket = requireSimS3Bucket(this.buckets, Bucket as SimS3BucketName);

    // Allow for potential non-deterministic sequencing of async events.
    await this.background.sequence();

    return { bucket, key: Key };
  }

  /**
   * Find the Object and ensure the caller may take the action on it.
   *
   * The decision can depend on the Object's tags, and the lookup comes first.
   * How it went is held until the caller is authorized, which leaves a refused
   * caller knowing nothing about which keys exist.
   */
  private async authorized(
    { bucket, key }: SimS3TaggingTarget,
    request: SimS3TaggingRequest,
    options: SimS3RequestOptions | undefined,
  ): Promise<SimS3ReachedObject> {
    const lookup = await simS3HoldLookup(
      async () => await bucket.taggableObject(key, request.input.VersionId),
    );
    const caller = this.authorizer.authorize(
      request.action,
      bucket,
      key,
      request.input.VersionId,
      options,
      {
        ...simS3StoredTagConditions(lookup.found?.tagSet),
        ...simS3RequestTagConditions(request.tags),
      },
    );

    return { taggable: lookup.reveal(), caller };
  }
}
