/**
 * A shard as DescribeStream reports it, down to what says where it stands among
 * the others.
 */
export interface SimKinesisDescribedShard {
  readonly ShardId: string;
  readonly ParentShardId?: string | undefined;
  readonly SequenceNumberRange?:
    | { readonly EndingSequenceNumber?: string | undefined }
    | undefined;
}

/**
 * The shards a consumer new to a stream starts on.
 *
 * One starting at the end of the stream takes the open shards. One starting
 * further back takes the oldest shards the stream still has, and reaches their
 * children by reading them to the end.
 */
export function simKinesisStartingShards(
  shards: readonly SimKinesisDescribedShard[],
  startingPosition: string,
): readonly string[] {
  const listed = new Set(shards.map((shard) => shard.ShardId));

  return shards
    .filter((shard) =>
      startingPosition === "LATEST"
        ? shard.SequenceNumberRange?.EndingSequenceNumber === undefined
        : !listed.has(shard.ParentShardId ?? ""),
    )
    .map((shard) => shard.ShardId);
}
