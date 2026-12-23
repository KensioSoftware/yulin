import { SimFirehoseInvalidArgumentException } from "../../error/sim-firehose.error.js";
import type { SimListTagsForDeliveryStreamCommandOutput } from "./tag.command.js";

const greatestPage = 50;

/**
 * One page of a delivery stream's tags, after the key a request names.
 */
export function simFirehoseTagPage(
  tags: SimListTagsForDeliveryStreamCommandOutput["Tags"],
  after: string | undefined,
  limit = greatestPage,
): Pick<SimListTagsForDeliveryStreamCommandOutput, "Tags" | "HasMoreTags"> {
  if (!(limit >= 1 && limit <= greatestPage)) {
    throw new SimFirehoseInvalidArgumentException(
      `Limit is ${String(limit)}, and must be between 1 and 50`,
    );
  }

  const start = tags.findIndex(({ Key }) => Key === after) + 1;
  const end = start + limit;

  return { Tags: tags.slice(start, end), HasMoreTags: end < tags.length };
}

/**
 * The list a request has to carry at least one entry of.
 */
export function requireSomeSimFirehose<T>(
  field: string,
  values: readonly T[] | undefined,
): readonly T[] {
  if (values === undefined || values.length === 0) {
    throw new SimFirehoseInvalidArgumentException(
      `${field} has to carry at least one entry`,
    );
  }

  return values;
}
