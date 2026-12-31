import { SimSsmInvalidAllowedPatternException } from "../../error/sim-ssm-policy.error.js";
import {
  SimSsmParameterPatternMismatchException,
  SimSsmValidationException,
} from "../../error/sim-ssm.error.js";

const maxPatternLength = 1024;

/**
 * Java syntax that compiles in JavaScript and means something else there. An
 * escaped letter JavaScript gives no meaning to is read as the letter itself.
 */
const misreadSyntax = /\\(?![BDSWbcdfknrstuvwx])[A-Za-z]|&&\[/v;

/**
 * Java syntax that JavaScript fails to compile, which is an inline flag, an
 * atomic group or a possessive quantifier.
 */
const uncompiledSyntax = /\(\?(?:[Udimsux\-]+\)|>)|[*+?\}]\+/v;

/**
 * Refuse a value its parameter's AllowedPattern does not match in full.
 *
 * Parameter Store compiles the pattern as a Java regular expression. This
 * compiles it as a JavaScript one, and refuses the syntax JavaScript lacks.
 */
export function simSsmRequireAllowedPattern(
  pattern: string,
  value: string,
): void {
  if (compiled(pattern).test(value)) {
    return;
  }

  throw new SimSsmParameterPatternMismatchException(
    `Parameter value, cannot be validated against allowedPattern: ${pattern}`,
  );
}

/**
 * Whether a pattern uses Java syntax that this simulation cannot apply.
 */
export function simSsmIsJavaOnlyPattern(pattern: string): boolean {
  const unescaped = withoutEscapedBackslashes(pattern);

  return (
    misreadSyntax.test(unescaped) ||
    (uncompiledSyntax.test(unescaped) && expression(pattern) === undefined)
  );
}

function withoutEscapedBackslashes(pattern: string): string {
  return pattern.replaceAll("\\\\", "");
}

function compiled(pattern: string): RegExp {
  if (pattern.length > maxPatternLength) {
    throw new SimSsmValidationException(
      `AllowedPattern holds at most ${String(maxPatternLength)} characters`,
    );
  }

  if (simSsmIsJavaOnlyPattern(pattern)) {
    throw new SimSsmInvalidAllowedPatternException(
      `The AllowedPattern '${pattern}' uses Java regular expression syntax ` +
        `that is not simulated`,
    );
  }

  const regExp = expression(pattern);

  if (regExp === undefined) {
    throw new SimSsmInvalidAllowedPatternException(
      `The AllowedPattern '${pattern}' is not a valid regular expression`,
    );
  }

  return regExp;
}

function expression(pattern: string): RegExp | undefined {
  try {
    // The pattern comes from whoever declared the parameter, and holds up
    // that author's own test run if it backtracks badly.
    // oxlint-disable-next-line security/detect-non-literal-regexp
    return new RegExp(`^(?:${pattern})$`);
  } catch {
    return undefined;
  }
}
