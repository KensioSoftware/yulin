import { SimEventPattern } from "../../../eventbridge/pattern/sim-event-pattern.js";
import { isRecord } from "../../../../util/type-guard/record.js";

/**
 * The operators EventBridge patterns have and Lambda does not list among its
 * filter rules.
 *
 * https://docs.aws.amazon.com/lambda/latest/dg/invocation-eventfiltering.html
 */
const eventBridgeOnlyOperators: ReadonlySet<string> = new Set([
  "cidr",
  "wildcard",
]);

/**
 * Every operator a condition is written with, including one nested inside
 * another.
 */
function operatorsInCondition(condition: unknown): readonly string[] {
  if (!isRecord(condition)) {
    return [];
  }

  return Object.entries(condition).flatMap(([name, operand]) => [
    name,
    ...operatorsInCondition(operand),
  ]);
}

function operatorsInField([name, value]: [string, unknown]): readonly string[] {
  if (!Array.isArray(value)) {
    return operatorsInPattern(value);
  }

  return value.flatMap((entry) =>
    name === "$or" ? operatorsInPattern(entry) : operatorsInCondition(entry),
  );
}

function operatorsInPattern(pattern: unknown): readonly string[] {
  return isRecord(pattern)
    ? Object.entries(pattern).flatMap(operatorsInField)
    : [];
}

/**
 * Read one filter's pattern with EventBridge's matcher, refusing an operator
 * Lambda filtering does not have.
 */
export function simLambdaFilterPattern(source: string): SimEventPattern {
  const pattern = SimEventPattern.of(source);
  const unavailable = operatorsInPattern(JSON.parse(source)).find((name) =>
    eventBridgeOnlyOperators.has(name),
  );

  if (unavailable !== undefined) {
    throw new Error(`Lambda event filtering has no ${unavailable} operator`);
  }

  return pattern;
}
