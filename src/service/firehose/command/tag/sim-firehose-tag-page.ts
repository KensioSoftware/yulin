import { SimFirehoseInvalidArgumentException } from "../../error/sim-firehose.error.js";
import { assertSimFirehoseTagKey } from "../../tag/sim-firehose-tags.js";
import type { SimListTagsForDeliveryStreamCommandOutput } from "./tag.command.js";

const greatestPage = 50;

/** The most entries one request to tag or untag carries. */
const greatestList = 50;

/**
 * One page of a delivery stream's tags, after the key a request names.
 */
export function simFirehoseTagPage(
  tags: SimListTagsForDeliveryStreamCommandOutput["Tags"],
  after: string | undefined,
  limit = greatestPage,
): Pick<SimListTagsForDeliveryStreamCommandOutput, "Tags" | "HasMoreTags"> {
  if (!(Number.isSafeInteger(limit) && limit >= 1 && limit <= greatestPage)) {
    throw new SimFirehoseInvalidArgumentException(
      `Limit is ${String(limit)}, and must be a whole number between 1 and 50`,
    );
  }

  if (after !== undefined) {
    assertSimFirehoseTagKey(after);
  }

  const start = tags.findIndex(({ Key }) => Key === after) + 1;
  const end = start + limit;

  return { Tags: tags.slice(start, end), HasMoreTags: end < tags.length };
}

/**
 * The list a request has to carry 1 to 50 entries of.
 */
export function requireSomeSimFirehose<T>(
  field: string,
  values: readonly T[] | undefined,
): readonly T[] {
  if (
    values === undefined ||
    values.length === 0 ||
    values.length > greatestList
  ) {
    throw new SimFirehoseInvalidArgumentException(
      `${field} has to carry between 1 and 50 entries`,
    );
  }

  return values;
}
