import { assertDefined } from "../../../util/type-guard/defined.js";
import type { SimKinesisShard } from "./sim-kinesis-shard.js";

/**
 * The shards of one stream that take records.
 *
 * They are held apart from the closed ones, so placing a record costs the same
 * however many times its stream has been resharded.
 */
export class SimKinesisOpenShards {
  private readonly shards = new Set<SimKinesisShard>();

  /**
   * Take in a shard that has just opened.
   */
  add(shard: SimKinesisShard): void {
    this.shards.add(shard);
  }

  /**
   * Leave out a shard that has just closed.
   */
  remove(shard: SimKinesisShard): void {
    this.shards.delete(shard);
  }

  /**
   * The open shard whose slice of the hash key space a key falls in.
   *
   * The ranges cover the whole space between them, so one of them always
   * matches whatever a 128 bit hash lands on.
   */
  covering(hashKey: bigint): SimKinesisShard {
    const shard = this.shards
      .values()
      .find((candidate) => candidate.takes(hashKey));
    assertDefined(shard, `Kinesis shard covering hash key ${hashKey}`);

    return shard;
  }
}
