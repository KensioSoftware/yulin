import type { SimElbV2RewriteConfig } from "../../../command/rule/rule-transform.command.js";
import {
  SimElbV2UnsimulatedInputException,
  SimElbV2ValidationError,
} from "../../../error/sim-elbv2.error.js";
import { requireSimElbV2Regex } from "../../../regex/sim-elbv2-regex.js";

/**
 * The longest expression, and the longest replacement, real ELB takes.
 */
const maximumLength = 1024;

/**
 * A capture group as a replacement names one.
 */
const groupReference = /\$([1-9])/gu;

function requireText(
  value: string | undefined,
  member: string,
  described: string,
): string {
  if (value === undefined || value.length > maximumLength) {
    throw new SimElbV2ValidationError(
      `A '${described}' transform requires a ${member} of at most ` +
        `${String(maximumLength)} characters`,
    );
  }

  return value;
}

/**
 * One regular expression and what replaces the text it matches.
 */
export class SimElbV2Rewrite {
  private readonly expression: RegExp;
  private readonly replacement: string;

  private constructor(expression: RegExp, replacement: string) {
    this.expression = expression;
    this.replacement = replacement;
  }

  /**
   * Read the rewrite a transform is written with.
   *
   * ELB takes a list of them. Its documentation shows one in every example and
   * does not say how several combine, so a longer list is refused.
   */
  static read(
    rewrites: readonly SimElbV2RewriteConfig[] | undefined,
    described: string,
    flags: string,
  ): SimElbV2Rewrite {
    const [rewrite, ...others] = rewrites ?? [];

    if (rewrite === undefined) {
      throw new SimElbV2ValidationError(
        `A '${described}' transform requires a rewrite`,
      );
    }

    if (others.length > 0) {
      throw new SimElbV2UnsimulatedInputException(
        `A '${described}' transform with more than one rewrite is not ` +
          `simulated`,
      );
    }

    return new SimElbV2Rewrite(
      requireSimElbV2Regex(
        requireText(rewrite.Regex, "Regex", described),
        `'${described}' transform`,
        flags,
      ),
      requireText(rewrite.Replace, "Replace", described),
    );
  }

  /**
   * Rewrite the first match in a value, leaving a value with no match as it
   * was.
   *
   * The replacement is read here rather than by `String.replace`, which gives
   * sequences such as `$&` a meaning ELB does not document. A group that took
   * no part in the match is empty.
   */
  apply(value: string): string {
    const match = this.expression.exec(value);

    if (match === null) {
      return value;
    }

    const replaced = this.replacement.replaceAll(
      groupReference,
      (_reference, group: string) => match[Number(group)] ?? "",
    );

    return (
      value.slice(0, match.index) +
      replaced +
      value.slice(match.index + match[0].length)
    );
  }
}
