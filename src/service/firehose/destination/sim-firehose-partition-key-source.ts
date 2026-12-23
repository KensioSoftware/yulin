import { SimFirehoseInvalidArgumentException } from "../error/sim-firehose.error.js";
import type { SimFirehoseObjectPrefixes } from "../prefix/sim-firehose-object-prefixes.js";
import type { SimFirehoseProcessing } from "../processing/sim-firehose-processing.js";

/**
 * Refuse a prefix taking partition keys from a function the destination does
 * not have. Every record would go to the error output for want of them.
 */
export function assertSimFirehosePartitionKeySource(
  { requiredPartitionKeys }: SimFirehoseObjectPrefixes,
  { transform }: SimFirehoseProcessing,
): void {
  if (transform === undefined && requiredPartitionKeys.length > 0) {
    throw new SimFirehoseInvalidArgumentException(
      "Prefix takes a partition key from Lambda, and ProcessingConfiguration " +
        "has no enabled Lambda processor to set one",
    );
  }
}
