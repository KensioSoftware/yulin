import { simAwsTagPairs } from "../../../aws/tag/sim-aws-resource-tags.js";
import type { SimIamCreateTag } from "../../../iam/tag/sim-iam-tag-on-create.js";

/**
 * The tags of a request, as key and value pairs.
 */
export function simCloudWatchTagPairs(
  tags: readonly SimIamCreateTag[] = [],
): readonly (readonly [string, string])[] {
  return simAwsTagPairs(tags.map(({ Key, Value }) => [Key, Value]));
}
