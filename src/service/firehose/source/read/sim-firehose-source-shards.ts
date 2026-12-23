import { SimKinesisShardSuccession } from "../../../kinesis/consumer/sim-kinesis-shard-succession.js";
import type { SimFirehoseSourceRecord } from "../sim-firehose-record-source.js";
import {
  SimFirehoseSourceShard,
  type SimFirehoseSourceStream,
} from "./sim-firehose-source-shard.js";
import { simFirehoseSourceShardIds } from "./sim-firehose-source-shard-ids.js";

/**
 * How many records one read of a shard asks for, which is the most one
 * GetRecords call hands back.
 */
const shardReadLimit = 10_000;

/**
 * What one read across every shard came back with.
 *
 * `unfinished` says there may be records behind what came back. Either a shard
 * handed back everything it was asked for, or the read reached the end of one
 * and has its children to start on.
 */
export interface SimFirehoseSourceRead {
  readonly records: readonly SimFirehoseSourceRecord[];
  readonly unfinished: boolean;
}

/**
 * Every shard of the stream one delivery stream is reading.
 *
 * All of them are read, because a delivery stream delivers the whole stream
 * rather than part of it. A shard that has been split or merged gives way to
 * its children once it has been read to the end.
 */
export class SimFirehoseSourceShards {
  private readonly source: SimFirehoseSourceStream;
  private readonly succession = new SimKinesisShardSuccession();
  private shards: readonly SimFirehoseSourceShard[] = [];

  constructor(source: SimFirehoseSourceStream) {
    this.source = source;
  }

  /**
   * Find every open shard of the stream and open each at the end of it, as the
   * source Role.
   */
  async openAtLatest(): Promise<void> {
    const { records, streamArn, caller } = this.source;
    const shardIds = await simFirehoseSourceShardIds(
      records,
      streamArn,
      caller,
    );

    this.shards = await this.openAll(shardIds, "LATEST");
  }

  /**
   * Read every shard, in the order the stream reported them.
   *
   * Real Firehose reads its shards in parallel too, and the order records from
   * different shards land in one Object is nothing it promises. Reporting them
   * shard by shard is what keeps a simulated delivery deterministic.
   */
  async read(): Promise<SimFirehoseSourceRead> {
    const reads = await Promise.all(
      this.shards.map(async (shard) => ({
        shard,
        ...(await shard.read(shardReadLimit)),
      })),
    );
    const following = reads.flatMap(({ shard, children }) =>
      children === undefined
        ? []
        : this.succession.after(shard.shardId, children),
    );

    this.shards = [
      ...reads.flatMap(({ shard, children }) =>
        children === undefined ? [shard] : [],
      ),
      ...(await this.openAll(following, "TRIM_HORIZON")),
    ];

    return {
      records: reads.flatMap(({ records }) => records),
      unfinished:
        following.length > 0 ||
        reads.some(({ records }) => records.length === shardReadLimit),
    };
  }

  private async openAll(
    shardIds: readonly string[],
    from: "LATEST" | "TRIM_HORIZON",
  ): Promise<readonly SimFirehoseSourceShard[]> {
    return await Promise.all(
      shardIds.map(async (shardId) =>
        SimFirehoseSourceShard.open(this.source, shardId, from),
      ),
    );
  }
}
