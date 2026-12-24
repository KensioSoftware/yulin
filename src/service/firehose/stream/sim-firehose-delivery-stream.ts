import {
  type SimAwsResourceTags,
  simAwsTagPairs,
} from "../../aws/tag/sim-aws-resource-tags.js";
import type { SimFirehoseS3Destination } from "../destination/sim-firehose-s3-destination.js";
import type {
  SimFirehoseDeliveryStreamType,
  SimFirehoseSource,
} from "../source/sim-firehose-source.js";
import type { SimIamCreateTag } from "../../iam/tag/sim-iam-tag-on-create.js";
import { simFirehoseTags } from "../tag/sim-firehose-tags.js";

/**
 * The id real Firehose gives a delivery stream's first destination.
 *
 * A delivery stream has one destination, so every simulated delivery stream
 * reports this one.
 */
export const simFirehoseDestinationId = "destinationId-000000000001";

/**
 * The states a delivery stream reports.
 *
 * A simulated delivery stream is ACTIVE from the moment CreateDeliveryStream
 * answers. Real Firehose spends a minute or so in CREATING, and a test that had
 * to wait it out would be waiting on nothing.
 */
export type SimFirehoseDeliveryStreamStatus = "ACTIVE";

interface SimFirehoseDeliveryStreamProperties {
  readonly name: string;
  readonly arn: string;
  readonly destination: SimFirehoseS3Destination;
  readonly source: SimFirehoseSource;
  readonly createdAt: Date;
  readonly tags?: readonly SimIamCreateTag[] | undefined;
}

/**
 * One delivery stream: where its records come from, where they go, and its
 * tags.
 *
 * The version starts at 1 and moves on with every UpdateDestination. It is the
 * number after the name in a delivered Object's key.
 */
export class SimFirehoseDeliveryStream {
  public readonly name: string;
  public readonly arn: string;
  public readonly source: SimFirehoseSource;
  public readonly createdAt: Date;
  public readonly tags: SimAwsResourceTags = simFirehoseTags();
  public readonly status: SimFirehoseDeliveryStreamStatus = "ACTIVE";
  #destination: SimFirehoseS3Destination;
  #version = 1;

  constructor(properties: SimFirehoseDeliveryStreamProperties) {
    this.name = properties.name;
    this.arn = properties.arn;
    this.#destination = properties.destination;
    this.source = properties.source;
    this.createdAt = properties.createdAt;
    this.tags.apply(
      simAwsTagPairs(
        (properties.tags ?? []).map(({ Key, Value }) => [Key, Value]),
      ),
    );
  }

  /**
   * Where this delivery stream gets its records, as it reports it.
   */
  get deliveryStreamType(): SimFirehoseDeliveryStreamType {
    return this.source.deliveryStreamType;
  }

  /**
   * Where this delivery stream delivers.
   */
  get destination(): SimFirehoseS3Destination {
    return this.#destination;
  }

  /**
   * Which version of its configuration this delivery stream is at.
   */
  get versionId(): string {
    return String(this.#version);
  }

  /**
   * Deliver somewhere else, or some other way, from now on.
   */
  updateDestination(destination: SimFirehoseS3Destination): void {
    this.#destination = destination;
    this.#version += 1;
  }
}
