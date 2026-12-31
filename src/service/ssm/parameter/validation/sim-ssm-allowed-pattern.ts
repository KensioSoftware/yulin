import { SimSsmInvalidAllowedPatternException } from "../../error/sim-ssm-policy.error.js";
import {
  SimSsmParameterPatternMismatchException,
  SimSsmValidationException,
} from "../../error/sim-ssm.error.js";

const maxPatternLength = 1024;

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

function compiled(pattern: string): RegExp {
  if (pattern.length > maxPatternLength) {
    throw new SimSsmValidationException(
      `AllowedPattern holds at most ${String(maxPatternLength)} characters`,
    );
  }

  try {
    // The pattern comes from whoever declared the parameter, and holds up
    // that author's own test run if it backtracks badly.
    // oxlint-disable-next-line security/detect-non-literal-regexp
    return new RegExp(`^(?:${pattern})$`);
  } catch {
    throw new SimSsmInvalidAllowedPatternException(
      `The AllowedPattern '${pattern}' is not a valid regular expression`,
    );
  }
}
