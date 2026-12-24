import { SimAwsResourceTags } from "../../aws/tag/sim-aws-resource-tags.js";
import {
  SimKinesisInvalidArgumentException,
  SimKinesisLimitExceededException,
} from "../error/sim-kinesis.error.js";

/**
 * The most tags a stream holds.
 */
const greatestTags = 50;

const tagKey = /^[\p{L}\p{Z}\p{N}_.:\/=+\-@%]{1,128}$/v;

/**
 * Refuse a tag key no stream could hold.
 */
export function assertSimKinesisTagKey(key: string): void {
  if (!tagKey.test(key) || key.toLowerCase().startsWith("aws:")) {
    throw new SimKinesisInvalidArgumentException(
      `${JSON.stringify(key)} is not a tag key a stream can hold`,
    );
  }
}

/**
 * An empty set of tags, held to the rules Kinesis has for them.
 */
export function simKinesisTags(): SimAwsResourceTags {
  return new SimAwsResourceTags({
    greatest: greatestTags,
    characters: /^[\p{L}\p{Z}\p{N}_.:\/=+\-@%]*$/v,
    invalid: (message) => new SimKinesisInvalidArgumentException(message),
    tooMany: (message) => new SimKinesisLimitExceededException(message),
  });
}
