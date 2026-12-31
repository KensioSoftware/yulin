import { SimWafInvalidParameterException } from "../error/sim-wafv2.error.js";
import type { SimWafUnsimulatedPart } from "../resource/sim-waf-unsimulated-part.js";
import { readSimWafRegex } from "../statement/sim-waf-regex.js";

/**
 * Minimal structural WAFv2 Regex.
 */
export interface SimWafRegularExpressionInput {
  readonly RegexString?: string | undefined;
}

/**
 * Read the expressions a pattern set was written with.
 */
export function simWafPatternStrings(
  regularExpressions: readonly SimWafRegularExpressionInput[],
): readonly string[] {
  return regularExpressions.map((regularExpression) =>
    requiredRegexString(regularExpression),
  );
}

function requiredRegexString(
  regularExpression: SimWafRegularExpressionInput,
): string {
  if (regularExpression.RegexString === undefined) {
    throw new SimWafInvalidParameterException(
      "Error reason: A regular expression needs a RegexString, field: " +
        "REGULAR_EXPRESSION, parameter: RegexString",
    );
  }

  return regularExpression.RegexString;
}

/**
 * The expressions of a pattern set, compiled.
 */
export interface SimWafCompiledExpressions {
  readonly expressions: readonly RegExp[];

  /** The ones holding something a JavaScript expression cannot say. */
  readonly unsimulated: readonly SimWafUnsimulatedPart[];
}

/**
 * Compile the expressions of a pattern set, refusing the set when WAF would
 * refuse one of them.
 *
 * An expression WAF takes and this simulation cannot compile matches nothing
 * and is reported. The rest of the set goes on matching.
 */
export function compiledSimWafExpressions(
  patterns: readonly string[],
): SimWafCompiledExpressions {
  const expressions: RegExp[] = [];
  const unsimulated: SimWafUnsimulatedPart[] = [];

  for (const pattern of patterns) {
    const reading = readSimWafRegex(pattern);

    if (reading.outcome === "invalid") {
      throw new SimWafInvalidParameterException(
        `Error reason: The regular expression is not valid, field: ` +
          `REGULAR_EXPRESSION, parameter: ${pattern}`,
      );
    }

    if (reading.outcome === "compiled") {
      expressions.push(reading.expression);
    } else {
      unsimulated.push({
        part: `RegularExpressionList.${pattern}`,
        reason:
          `the construct ${reading.construct} has no equivalent in a ` +
          `JavaScript regular expression, so this expression matches ` +
          `nothing`,
      });
    }
  }

  return {
    expressions,
    unsimulated,
  };
}
