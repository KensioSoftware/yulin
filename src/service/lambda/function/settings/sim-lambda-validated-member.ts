import { SimLambdaValidationException } from "../../error/sim-lambda.error.js";

interface SimLambdaIntegerBounds {
  readonly minimum: number;
  readonly maximum: number;
}

/**
 * Refuse a whole number outside the bounds the Lambda API documents for it,
 * and pass one that was left out.
 */
export function requireLambdaInteger(
  member: string,
  value: number | undefined,
  bounds: SimLambdaIntegerBounds,
): void {
  if (value === undefined) {
    return;
  }

  if (!Number.isSafeInteger(value)) {
    throw refusedMember(member, value, "Member must be an integer");
  }
  if (value < bounds.minimum) {
    throw refusedMember(
      member,
      value,
      `Member must have value greater than or equal to ${String(bounds.minimum)}`,
    );
  }
  if (value > bounds.maximum) {
    throw refusedMember(
      member,
      value,
      `Member must have value less than or equal to ${String(bounds.maximum)}`,
    );
  }
}

/**
 * Read a member the Lambda API documents as one of a set of values, refusing
 * anything else.
 */
export function requireLambdaEnum<T extends string>(
  member: string,
  value: string | undefined,
  allowed: readonly T[],
): T | undefined {
  if (value === undefined) {
    return undefined;
  }

  const found = allowed.find((candidate) => candidate === value);

  if (found === undefined) {
    throw refusedMember(
      member,
      value,
      `Member must satisfy enum value set: [${allowed.join(", ")}]`,
    );
  }

  return found;
}

/**
 * Refuse a string longer than the Lambda API documents for it.
 */
export function requireLambdaLength(
  member: string,
  value: string | undefined,
  maximum: number,
): void {
  if (value !== undefined && value.length > maximum) {
    throw refusedMember(
      member,
      value,
      `Member must have length less than or equal to ${String(maximum)}`,
    );
  }
}

/**
 * Refuse a string that does not match the pattern the Lambda API documents
 * for it.
 */
export function requireLambdaPattern(
  member: string,
  value: string | undefined,
  pattern: RegExp,
): void {
  if (value !== undefined && !pattern.test(value)) {
    throw refusedMember(
      member,
      value,
      `Member must satisfy regular expression pattern: ${pattern.source}`,
    );
  }
}

/**
 * What the Lambda API answers a request with when one member breaks a
 * constraint.
 */
function refusedMember(
  member: string,
  value: string | number,
  constraint: string,
): SimLambdaValidationException {
  return new SimLambdaValidationException(
    `1 validation error detected: Value '${String(value)}' at '${member}' ` +
      `failed to satisfy constraint: ${constraint}`,
  );
}
