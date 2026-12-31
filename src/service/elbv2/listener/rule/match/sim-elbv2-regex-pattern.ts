import { SimElbV2ValidationError } from "../../../error/sim-elbv2.error.js";
import { requireSimElbV2Regex } from "../../../regex/sim-elbv2-regex.js";
import type { SimElbV2ConditionPattern } from "./sim-elbv2-condition-matcher.js";

/**
 * The longest `RegexValues` entry real ELB takes.
 */
const maximumLength = 128;

/**
 * One `RegexValues` entry, compiled.
 *
 * The expression is looked for anywhere in the value. A rule meant to compare
 * the whole of it anchors the expression with `^` and `$`, as the examples in
 * the ELB documentation do.
 */
export class SimElbV2RegexPattern implements SimElbV2ConditionPattern {
  public readonly wildcards = 0;

  private readonly expression: RegExp;

  constructor(source: string, field: string, flags: string) {
    if (source === "") {
      throw new SimElbV2ValidationError(
        `A '${field}' condition regular expression cannot be empty`,
      );
    }

    if (source.length > maximumLength) {
      throw new SimElbV2ValidationError(
        `A '${field}' condition regular expression is ${String(source.length)} characters, and ELB takes at most ${String(maximumLength)}`,
      );
    }

    this.expression = requireSimElbV2Regex(
      source,
      `'${field}' condition`,
      flags,
    );
  }

  matches(value: string): boolean {
    return this.expression.test(value);
  }
}
