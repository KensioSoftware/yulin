import type { SimAwsResourceTags } from "../../aws/tag/sim-aws-resource-tags.js";
import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import { SimKinesisResourceNotFoundException } from "../error/sim-kinesis.error.js";
import type {
  SimKinesisPut,
  SimKinesisPutPlacement,
} from "./sim-kinesis-put.js";
import { simKinesisTrimPoint } from "./sim-kinesis-retention.js";
import { SimKinesisResharding } from "./sim-kinesis-resharding.js";
import type { SimKinesisShard } from "./sim-kinesis-shard.js";
import { SimKinesisShardMap } from "./sim-kinesis-shard-map.js";
import { simKinesisStreamArn } from "./sim-kinesis-stream-arn.js";
import type { SimKinesisStreamMode } from "./sim-kinesis-stream-mode.js";
import type { SimKinesisStreamName } from "./sim-kinesis-stream-name.js";
import { simKinesisTags } from "./sim-kinesis-tags.js";

/**
 * Where a stream is between being created and being deleted.
 *
 * Real Kinesis also has `CREATING`, `DELETING` and `UPDATING`, which it passes
 * through while it brings shards up, takes them down or reshards. Nothing here
 * takes any time over that. A stream is `ACTIVE` from the moment it exists.
 */
export type SimKinesisStreamStatus = "ACTIVE";

interface SimKinesisStreamProperties {
  readonly name: SimKinesisStreamName;
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly mode: SimKinesisStreamMode;
  readonly shardCount: number;
  readonly retentionHours: number;
  readonly createdAt: Date;
  readonly tags: Readonly<Record<string, string>>;
}

/**
 * One simulated Kinesis data stream, and the shards its records are on.
 */
export class SimKinesisStream {
  public readonly name: string;
  public readonly arn: string;
  public readonly mode: SimKinesisStreamMode;
  public readonly createdAt: Date;
  public readonly status: SimKinesisStreamStatus = "ACTIVE";

  /**
   * The tags on this stream, for the commands that change them.
   */
  public readonly resourceTags: SimAwsResourceTags = simKinesisTags();

  /**
   * What splits and merges the shards of this stream.
   */
  public readonly resharding: SimKinesisResharding;

  private readonly shardMap: SimKinesisShardMap;
  private retention: number;

  constructor(properties: SimKinesisStreamProperties) {
    this.name = properties.name.value;
    this.arn = simKinesisStreamArn(
      properties.accountRegionScope,
      properties.name.value,
    );
    this.mode = properties.mode;
    this.createdAt = properties.createdAt;
    this.resourceTags.apply(properties.tags);
    this.retention = properties.retentionHours;
    this.shardMap = new SimKinesisShardMap({
      shardCount: properties.shardCount,
      openedAt: properties.createdAt,
    });
    this.resharding = new SimKinesisResharding(this.shardMap);
  }

  /**
   * The tags on this stream, value by key.
   */
  get tags(): Readonly<Record<string, string>> {
    return this.resourceTags.record();
  }

  /**
   * The shards of this stream, in the order they were opened.
   *
   * A closed shard is among them until the retention window has passed it.
   */
  get shards(): readonly SimKinesisShard[] {
    return this.shardMap.shards;
  }

  /**
   * The shards taking records.
   */
  get openShards(): readonly SimKinesisShard[] {
    return this.shards.filter((shard) => shard.isOpen);
  }

  /**
   * The oldest instant this stream holds anything from.
   *
   * That is when it was created, until the retention window has moved past it.
   * It is as of the last time retention was applied.
   */
  get trimHorizon(): Date {
    return this.shardMap.trimHorizon;
  }

  /**
   * How long this stream keeps a record.
   */
  get retentionHours(): number {
    return this.retention;
  }

  /**
   * Change how long this stream keeps a record.
   *
   * Real Kinesis moves it with IncreaseStreamRetentionPeriod and
   * DecreaseStreamRetentionPeriod, and a record already older than the new
   * window is gone from the next read.
   */
  setRetentionHours(hours: number): void {
    this.retention = hours;
  }

  /**
   * Resolve a shard of this stream, or refuse.
   */
  requireShard(shardId: string): SimKinesisShard {
    const found = this.shardMap.find(shardId);

    if (found === undefined) {
      throw new SimKinesisResourceNotFoundException(
        `Shard ${shardId} does not exist in stream ${this.name}`,
      );
    }

    return found;
  }

  /**
   * The shards that were split or merged from a shard.
   */
  childrenOf(shard: SimKinesisShard): readonly SimKinesisShard[] {
    return this.shardMap.childrenOf(shard.shardId);
  }

  /**
   * Put one record onto the shard its partition key falls on.
   *
   * An explicit hash key overrides the partition key for that placement, which
   * is what real Kinesis does with one. The partition key is still carried on
   * the record and handed back to whoever reads it.
   */
  put(record: SimKinesisPut): SimKinesisPutPlacement {
    return this.shardMap.place(record);
  }

  /**
   * Drop whatever the retention window has outlived, on every shard.
   *
   * This is applied when the stream is read rather than scheduled, which is
   * what `simKinesisTrimPoint` explains. Running it twice at one instant does
   * nothing the second time.
   */
  applyRetention(instant: Date): void {
    this.shardMap.trim(simKinesisTrimPoint(instant, this.retention));
  }
}
