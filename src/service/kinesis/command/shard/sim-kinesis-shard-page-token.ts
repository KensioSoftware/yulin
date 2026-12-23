import { isRecord } from "../../../../util/type-guard/record.js";
import {
  SimKinesisExpiredNextTokenException,
  SimKinesisInvalidArgumentException,
} from "../../error/sim-kinesis.error.js";
import type { SimKinesisShardFilter } from "./shard.command.js";

/**
 * How long real Kinesis honours a ListShards token for.
 */
const tokenLifetimeMillis = 300 * 1000;

/**
 * The rest of a shard listing, as a token stands for it.
 */
export interface SimKinesisShardPageToken {
  readonly streamArn: string;
  readonly after: string;
  readonly filter: SimKinesisShardFilter | undefined;
}

/**
 * Write the token that reads on from a page of shards.
 */
export function simKinesisShardPageToken(
  page: SimKinesisShardPageToken,
  issuedAt: Date,
): string {
  const { streamArn, after, filter } = page;
  const content = {
    streamArn,
    after,
    issuedAt: issuedAt.getTime(),
    type: filter?.Type,
    shardId: filter?.ShardId,
    timestamp: filter?.Timestamp?.getTime(),
  };

  return Buffer.from(JSON.stringify(content), "utf8").toString("base64url");
}

/**
 * Read a token back, refusing one this simulation never wrote and one more
 * than 300 seconds old.
 */
export function readSimKinesisShardPageToken(
  token: string,
  now: Date,
): SimKinesisShardPageToken {
  const { streamArn, after, issuedAt, type, shardId, timestamp } =
    decoded(token);

  if (
    typeof streamArn !== "string" ||
    typeof after !== "string" ||
    typeof issuedAt !== "number"
  ) {
    throw new SimKinesisInvalidArgumentException("NextToken is not valid");
  }

  if (now.getTime() - issuedAt > tokenLifetimeMillis) {
    throw new SimKinesisExpiredNextTokenException(
      "NextToken is more than 300 seconds old",
    );
  }

  return {
    streamArn,
    after,
    filter:
      typeof type === "string"
        ? {
            Type: type,
            ShardId: typeof shardId === "string" ? shardId : undefined,
            Timestamp:
              typeof timestamp === "number" ? new Date(timestamp) : undefined,
          }
        : undefined,
  };
}

function decoded(token: string): Readonly<Record<string, unknown>> {
  try {
    const content: unknown = JSON.parse(
      Buffer.from(token, "base64url").toString("utf8"),
    );

    return isRecord(content) ? content : {};
  } catch {
    return {};
  }
}
