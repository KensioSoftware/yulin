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
 * The characters a tag key or value may have.
 */
const permittedCharacters = /^[\p{L}\p{Z}\p{N}_.:\/=+\-@]*$/v;

/**
 * Whether a tag key is one AWS keeps for itself.
 *
 * ECS puts such tags on a task for `enableECSManagedTags`. They leave the
 * number of tags a caller may add alone.
 */
export function isSimEcsReservedTagKey(key: string): boolean {
  return reservedPrefix.test(key);
}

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

/**
 * Refuse a tag key that a caller could neither add nor remove.
 */
export function simEcsRefuseInvalidTagKey(key: string): void {
  if (key === "" || characterCount(key) > maximumKeyLength) {
    throw new SimEcsInvalidParameterException(
      `A tag key has from 1 to ${String(maximumKeyLength)} characters.`,
    );
  }

  refuseUnusableText(key, key);
}

/**
 * How many characters some text has, counting one outside the Basic
 * Multilingual Plane once.
 */
function characterCount(text: string): number {
  return text.replaceAll(/./gsv, "_").length;
}

function refuseInvalidTag(tag: SimEcsTag): void {
  const { key = "", value = "" } = tag;

  simEcsRefuseInvalidTagKey(key);

  if (characterCount(value) > maximumValueLength) {
    throw new SimEcsInvalidParameterException(
      `The value of tag ${key} has more than ` +
        `${String(maximumValueLength)} characters.`,
    );
  }

  refuseUnusableText(key, value);
}

/**
 * Refuse the key or value of a tag for what is written in it.
 */
function refuseUnusableText(key: string, text: string): void {
  if (!permittedCharacters.test(text)) {
    throw new SimEcsInvalidParameterException(
      `The tag ${key} has a character other than letters, numbers, spaces ` +
        `and _ . : / = + - @.`,
    );
  }

  if (reservedPrefix.test(text)) {
    throw new SimEcsInvalidParameterException(
      `The tag ${key} uses the aws: prefix, which is reserved for AWS.`,
    );
  }
}
