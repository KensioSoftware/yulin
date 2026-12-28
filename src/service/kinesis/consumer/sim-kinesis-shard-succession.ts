/**
 * A shard as GetRecords names it among the children of one read to its end.
 */
export interface SimKinesisSucceedingShard {
  readonly ShardId?: string | undefined;
  readonly ParentShards?: readonly string[] | undefined;
}

/**
 * Which shards a consumer may start on, once it has read others to their end.
 *
 * AWS services reading a stream finish a parent shard before they start its
 * children. Records sharing a partition key then arrive in the order they were
 * put, across a reshard. A merged shard has two parents and waits for both.
 */
export class SimKinesisShardSuccession {
  private readonly finished = new Set<string>();

  /**
   * Take a shard as read to its end, answering with the children it was the
   * last parent of.
   */
  after(
    shardId: string,
    children: readonly SimKinesisSucceedingShard[],
  ): readonly string[] {
    this.finished.add(shardId);

    return children.flatMap(({ ShardId, ParentShards = [] }) =>
      ShardId !== undefined &&
      ParentShards.every((parent) => this.finished.has(parent))
        ? [ShardId]
        : [],
    );
  }
}
