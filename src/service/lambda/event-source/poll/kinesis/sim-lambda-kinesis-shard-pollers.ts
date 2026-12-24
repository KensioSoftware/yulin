import {
  simLambdaKinesisShardPollerFor,
  simLambdaStartAfterReshard,
  type SimLambdaKinesisStreamPolling,
} from "./sim-lambda-kinesis-stream-polling.js";
import {
  type SimKinesisSucceedingShard,
  SimKinesisShardSuccession,
} from "../../../../kinesis/consumer/sim-kinesis-shard-succession.js";
import { assertDefined } from "../../../../../util/type-guard/defined.js";
import type { SimLambdaEventSourceStart } from "../../sim-lambda-event-source-starting-position.js";
import { simLambdaEventSourceFunction } from "../sim-lambda-event-source-function.js";
import type { SimLambdaKinesisShardPoller } from "./sim-lambda-kinesis-shard-poller.js";

/**
 * The shard pollers of one mapping's stream.
 *
 * The first shards are found on the first poll rather than when the mapping is
 * created, because finding them is a DescribeStream call made as the function's
 * execution role, and the function is what a poll starts from. After that a
 * shard's own last read says which shards follow it. A shard that has been split
 * or merged gives way to its children once every record on it is dealt with.
 */
export class SimLambdaKinesisShardPollers {
  private readonly properties: SimLambdaKinesisStreamPolling;
  private readonly succession = new SimKinesisShardSuccession();
  private held: ReadonlyMap<string, SimLambdaKinesisShardPoller> | undefined;

  constructor(properties: SimLambdaKinesisStreamPolling) {
    this.properties = properties;
  }

  /**
   * The shard pollers made so far, which is none until the first poll.
   */
  get made(): readonly SimLambdaKinesisShardPoller[] {
    return this.held?.values().toArray() ?? [];
  }

  /**
   * Stop every shard poller, and make no more.
   *
   * Stopping settles this collection on having none. Finding the shards is a
   * DescribeStream call, and a delivery is a function call. A mapping stopped
   * while either is in flight would otherwise come back to shard pollers made
   * after it stopped, which nothing would ever stop.
   */
  stop(): void {
    for (const shardPoller of this.made) {
      shardPoller.stop();
    }

    this.held = new Map();
  }

  /**
   * The shard pollers of this stream, making them if this is the first poll.
   *
   * A mapping that is not polling yet, or whose function has gone, has none:
   * there is nothing to poll as, and the poll that follows activation makes
   * them.
   */
  async polling(): Promise<readonly SimLambdaKinesisShardPoller[]> {
    const { mapping, functions } = this.properties;

    if (this.held !== undefined || !mapping.isPolling) {
      return this.made;
    }

    const simFunction = simLambdaEventSourceFunction(functions, mapping);

    if (simFunction === undefined) {
      return [];
    }

    const first = await this.firstFor(simFunction.roleArn);

    // Stopping may have happened while the shards were being asked for, and it
    // settles this collection on having none. Keeping whatever is already
    // settled is what drops the pollers that arrived too late.
    this.held ??= first;

    return this.made;
  }

  /**
   * One poller for each shard the mapping starts on.
   */
  private async firstFor(
    roleArn: string,
  ): Promise<ReadonlyMap<string, SimLambdaKinesisShardPoller>> {
    const { mapping, eventSourceArn, kinesisStreams } = this.properties;
    assertDefined(mapping.start, "stream mapping start position");

    const shardIds = await kinesisStreams.shardIds({
      streamArn: eventSourceArn.value,
      caller: { kind: "arn", arn: roleArn },
      startingPosition: mapping.start.position,
    });

    return new Map(
      shardIds.map((shardId) => [shardId, this.pollerFor(shardId, roleArn)]),
    );
  }

  /**
   * Leave a shard behind and start on the ones that follow it.
   *
   * A shard already left, or a mapping already stopped, has nothing to follow.
   * The shard is stopped, since a wake-up noted during its last batch would
   * otherwise read that batch again.
   */
  private follow(
    shardId: string,
    roleArn: string,
    children: readonly SimKinesisSucceedingShard[],
  ): void {
    if (this.held?.has(shardId) !== true) {
      return;
    }

    this.held.get(shardId)?.stop();

    const start = simLambdaStartAfterReshard(this.properties.mapping.start);
    const started = this.succession
      .after(shardId, children)
      .map((child) => [child, this.pollerFor(child, roleArn, start)] as const);

    this.held = new Map([
      ...[...this.held].filter(([held]) => held !== shardId),
      ...started,
    ]);

    for (const [, shardPoller] of started) {
      shardPoller.pollNow();
    }
  }

  /**
   * A poller for one shard, which gives way to the shard's children.
   */
  private pollerFor(
    shardId: string,
    roleArn: string,
    start?: SimLambdaEventSourceStart,
  ): SimLambdaKinesisShardPoller {
    return simLambdaKinesisShardPollerFor(this.properties, {
      shardId,
      roleArn,
      start,
      finished: (children): void => {
        this.follow(shardId, roleArn, children);
      },
    });
  }
}
