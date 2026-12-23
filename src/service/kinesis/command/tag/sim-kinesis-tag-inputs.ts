import { SimKinesisInvalidArgumentException } from "../../error/sim-kinesis.error.js";
import type {
  SimKinesisTagOutput,
  SimListTagsForStreamCommandOutput,
} from "./tag.command.js";

/**
 * The most tags one ListTagsForStream page carries.
 */
const greatestPage = 50;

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
  if (!(limit >= 1 && limit <= greatestPage)) {
    throw new SimKinesisInvalidArgumentException(
      `Limit is ${limit}, and must be between 1 and ${greatestPage}`,
    );
  }

  const start = tags.findIndex(({ Key }) => Key === after) + 1;
  const end = start + limit;

  return { Tags: tags.slice(start, end), HasMoreTags: end < tags.length };
}
