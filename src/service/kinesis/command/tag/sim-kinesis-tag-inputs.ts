import { SimKinesisInvalidArgumentException } from "../../error/sim-kinesis.error.js";
import { assertSimKinesisTagKey } from "../../stream/sim-kinesis-tags.js";
import type {
  SimKinesisTagOutput,
  SimListTagsForStreamCommandOutput,
} from "./tag.command.js";

/**
 * The most tags one ListTagsForStream page carries.
 */
const greatestPage = 50;

/** The most tag keys one request takes off a stream. */
const greatestKeys = 50;

/**
 * The tags or tag keys a request has to carry.
 */
export function requiredSimKinesisTagInput<T extends object>(
  field: string,
  value: T | undefined,
): T {
  if (value === undefined || Object.keys(value).length === 0) {
    throw new SimKinesisInvalidArgumentException(
      `${field} has to carry at least one entry`,
    );
  }

  return value;
}

/**
 * The tag keys a request takes off a stream, which are 1 to 50 of them.
 */
export function requiredSimKinesisTagKeys(
  keys: readonly string[] | undefined,
): readonly string[] {
  const named = requiredSimKinesisTagInput("TagKeys", keys);

  if (named.length > greatestKeys) {
    throw new SimKinesisInvalidArgumentException(
      `TagKeys names ${named.length} keys, and takes at most ${greatestKeys}`,
    );
  }

  for (const key of named) {
    assertSimKinesisTagKey(key);
  }

  return named;
}

/**
 * The stream a request naming a resource means.
 */
export function simKinesisTaggedResource(resourceArn: string | undefined): {
  readonly StreamARN: string;
} {
  if (resourceArn === undefined || resourceArn === "") {
    throw new SimKinesisInvalidArgumentException("ResourceARN is required");
  }

  return { StreamARN: resourceArn };
}

/**
 * One page of a stream's tags, after the key a request names.
 */
export function simKinesisTagPage(
  tags: readonly SimKinesisTagOutput[],
  after: string | undefined,
  limit = greatestPage,
): Pick<SimListTagsForStreamCommandOutput, "Tags" | "HasMoreTags"> {
  if (!(Number.isSafeInteger(limit) && limit >= 1 && limit <= greatestPage)) {
    throw new SimKinesisInvalidArgumentException(
      `Limit is ${limit}, and must be a whole number between 1 and ${greatestPage}`,
    );
  }

  if (after !== undefined) {
    assertSimKinesisTagKey(after);
  }

  const start = tags.findIndex(({ Key }) => Key === after) + 1;
  const end = start + limit;

  return { Tags: tags.slice(start, end), HasMoreTags: end < tags.length };
}
