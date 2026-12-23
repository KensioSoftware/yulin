import { SimKinesisInvalidArgumentException } from "../../error/sim-kinesis.error.js";
import { simKinesisTrimHorizon } from "../../stream/sim-kinesis-retention.js";
import type { SimKinesisShard } from "../../stream/sim-kinesis-shard.js";
import type { SimKinesisStream } from "../../stream/sim-kinesis-stream.js";
import type { SimKinesisShardFilter } from "./shard.command.js";

type SimKinesisShardTest = (shard: SimKinesisShard) => boolean;

/**
 * The filters real Kinesis has.
 */
const filterTypes = [
  "AFTER_SHARD_ID",
  "AT_TRIM_HORIZON",
  "FROM_TRIM_HORIZON",
  "AT_LATEST",
  "AT_TIMESTAMP",
  "FROM_TIMESTAMP",
];

/**
 * Which shards a request's filter lets through. A request with no filter takes
 * every shard the retention window still holds.
 *
 * A filter at an instant takes the shards that were open then. A filter from an
 * instant also takes the shards opened since.
 */
export function simKinesisShardTest(
  filter: SimKinesisShardFilter | undefined,
  stream: SimKinesisStream,
  now: Date,
): SimKinesisShardTest {
  if (filter === undefined) {
    return everyShard;
  }

  const horizon = simKinesisTrimHorizon(stream, now);

  switch (filter.Type) {
    case "AFTER_SHARD_ID": {
      return afterShard(requiredShardId(filter));
    }

    case "AT_TRIM_HORIZON": {
      return openAt(horizon);
    }

    case "FROM_TRIM_HORIZON": {
      return everyShard;
    }

    case "AT_LATEST": {
      return openNow;
    }

    case "AT_TIMESTAMP": {
      return openAt(notBefore(requiredTimestamp(filter), horizon));
    }

    case "FROM_TIMESTAMP": {
      const instant = requiredTimestamp(filter);

      return (shard) => shard.outlived(instant);
    }

    case undefined:
    default: {
      throw new SimKinesisInvalidArgumentException(
        `ShardFilter.Type '${filter.Type}' is not one of ${filterTypes.join(", ")}`,
      );
    }
  }
}

function everyShard(): boolean {
  return true;
}

function openNow(shard: SimKinesisShard): boolean {
  return shard.isOpen;
}

function afterShard(shardId: string): SimKinesisShardTest {
  return (shard) => shard.shardId > shardId;
}

function openAt(instant: Date): SimKinesisShardTest {
  return (shard) =>
    shard.openedAt.getTime() <= instant.getTime() && shard.outlived(instant);
}

function notBefore(instant: Date, horizon: Date): Date {
  return instant.getTime() < horizon.getTime() ? horizon : instant;
}

function requiredShardId({ ShardId }: SimKinesisShardFilter): string {
  if (ShardId === undefined || ShardId === "") {
    throw new SimKinesisInvalidArgumentException(
      "An AFTER_SHARD_ID shard filter requires a ShardId",
    );
  }

  return ShardId;
}

function requiredTimestamp({ Type, Timestamp }: SimKinesisShardFilter): Date {
  if (Timestamp === undefined || Number.isNaN(Timestamp.getTime())) {
    throw new SimKinesisInvalidArgumentException(
      `A shard filter of type ${Type} requires a Timestamp that is a date`,
    );
  }

  return Timestamp;
}
