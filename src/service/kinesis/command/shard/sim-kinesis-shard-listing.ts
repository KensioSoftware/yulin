import {
  SimKinesisInvalidArgumentException,
  SimKinesisResourceNotFoundException,
} from "../../error/sim-kinesis.error.js";
import type { SimKinesisStream } from "../../stream/sim-kinesis-stream.js";
import type {
  SimKinesisShardFilter,
  SimListShardsCommandInput,
} from "./shard.command.js";
import { readSimKinesisShardPageToken } from "./sim-kinesis-shard-page-token.js";

/**
 * The most shards one page carries, whatever a request asks for.
 */
const greatestPage = 1000;

/**
 * The largest MaxResults a request may ask for.
 */
const greatestMaxResults = 10_000;

/**
 * Which stream a page is of, and where in it the page starts.
 */
interface SimKinesisShardListing {
  readonly StreamName?: string | undefined;
  readonly StreamARN?: string | undefined;
  readonly after: string | undefined;
  readonly filter: SimKinesisShardFilter | undefined;
}

/**
 * Read what a request lists, from its token when it carries one.
 */
export function simKinesisShardListing(
  input: SimListShardsCommandInput,
  now: Date,
): SimKinesisShardListing {
  const { StreamName, StreamARN, ExclusiveStartShardId, NextToken } = input;

  if (NextToken === undefined) {
    return {
      StreamName,
      StreamARN,
      after: ExclusiveStartShardId,
      filter: input.ShardFilter,
    };
  }

  const alongside = Object.entries({
    StreamName,
    StreamCreationTimestamp: input.StreamCreationTimestamp,
    ExclusiveStartShardId,
  }).find(([, value]) => value !== undefined);

  if (alongside !== undefined) {
    throw new SimKinesisInvalidArgumentException(
      `NextToken and ${alongside[0]} cannot be provided together`,
    );
  }

  const { streamArn, ...rest } = readSimKinesisShardPageToken(NextToken, now);

  return { StreamARN: streamArn, ...rest };
}

/**
 * Refuse a request about an earlier stream of the same name.
 */
export function assertSimKinesisCreatedAt(
  stream: SimKinesisStream,
  createdAt: Date | undefined,
): void {
  if (
    createdAt !== undefined &&
    createdAt.getTime() !== stream.createdAt.getTime()
  ) {
    throw new SimKinesisResourceNotFoundException(
      `Stream ${stream.name} was not created at ${createdAt.toISOString()}`,
    );
  }
}

/**
 * How many shards a page carries.
 */
export function simKinesisShardPageSize(maxResults = greatestPage): number {
  if (
    !Number.isSafeInteger(maxResults) ||
    maxResults < 1 ||
    maxResults > greatestMaxResults
  ) {
    throw new SimKinesisInvalidArgumentException(
      `MaxResults ${maxResults} is not a whole number from 1 to ${greatestMaxResults}`,
    );
  }

  return Math.min(maxResults, greatestPage);
}
