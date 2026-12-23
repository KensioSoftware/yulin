import { SimAwsResourceTags } from "../../aws/tag/sim-aws-resource-tags.js";
import {
  SimKinesisInvalidArgumentException,
  SimKinesisLimitExceededException,
} from "../error/sim-kinesis.error.js";

/**
 * The most tags a stream holds.
 */
const greatestTags = 50;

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
