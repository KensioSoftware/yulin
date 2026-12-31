import { SimEcsInvalidParameterException } from "../error/sim-ecs.error.js";
import type { SimEcsTag } from "../task-definition/sim-ecs-task-definition-parts.js";

/**
 * The most tags one ECS resource may carry.
 */
export const simEcsMaximumTags = 50;

const maximumKeyLength = 128;
const maximumValueLength = 256;

/**
 * Tags in the `aws:` namespace belong to AWS, in any mixture of case.
 */
const reservedPrefix = /^aws:/iv;

/**
 * Refuse the tags of a request that ECS would not take.
 *
 * https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_Tag.html
 */
export function simEcsRefuseInvalidTags(
  tags: readonly SimEcsTag[] | undefined,
): void {
  const declared = tags ?? [];
  const keys = new Set(declared.map((tag) => tag.key));

  if (declared.length > simEcsMaximumTags) {
    throw new SimEcsInvalidParameterException(
      `A resource takes at most ${String(simEcsMaximumTags)} tags.`,
    );
  }

  if (keys.size !== declared.length) {
    throw new SimEcsInvalidParameterException(
      "Each tag key may appear once in a request.",
    );
  }

  for (const tag of declared) {
    refuseInvalidTag(tag);
  }
}

function refuseInvalidTag(tag: SimEcsTag): void {
  const { key = "", value = "" } = tag;

  if (key === "" || key.length > maximumKeyLength) {
    throw new SimEcsInvalidParameterException(
      `A tag key has from 1 to ${String(maximumKeyLength)} characters.`,
    );
  }

  if (value.length > maximumValueLength) {
    throw new SimEcsInvalidParameterException(
      `The value of tag ${key} has more than ` +
        `${String(maximumValueLength)} characters.`,
    );
  }

  if (reservedPrefix.test(key) || reservedPrefix.test(value)) {
    throw new SimEcsInvalidParameterException(
      `The tag ${key} uses the aws: prefix, which is reserved for AWS.`,
    );
  }
}
