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

  /** When the stream has to have been created, where a request says. */
  readonly createdAt: Date | undefined;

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
  const {
    StreamName,
    StreamARN,
    StreamCreationTimestamp,
    ExclusiveStartShardId,
    NextToken,
  } = input;

  if (NextToken === undefined) {
    return {
      StreamName,
      StreamARN,
      createdAt: simKinesisCreationTimestamp(StreamCreationTimestamp),
      after: ExclusiveStartShardId,
      filter: input.ShardFilter,
    };
  }

  const alongside = Object.entries({
    StreamName,
    StreamCreationTimestamp,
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
 * The creation time a request carries, refusing one that is no date.
 */
function simKinesisCreationTimestamp(
  createdAt: Date | undefined,
): Date | undefined {
  if (createdAt !== undefined && Number.isNaN(createdAt.getTime())) {
    throw new SimKinesisInvalidArgumentException(
      "StreamCreationTimestamp is not a date",
    );
  }

  return createdAt;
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
