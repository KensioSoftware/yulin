import { SimSqsInvalidParameterValue } from "./sim-sqs.error.js";

interface SimSqsIntegerParameter {
  readonly name: string;
  readonly value: number | undefined;
  readonly minimum: number;
  readonly maximum: number;
}

/**
 * Read an integer request parameter, refusing one outside the range SQS
 * takes.
 */
export function simSqsIntegerParameter({
  name,
  value,
  minimum,
  maximum,
}: SimSqsIntegerParameter): number {
  if (
    value === undefined ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new SimSqsInvalidParameterValue(
      `Value ${String(value)} for parameter ${name} is invalid. Reason: Must ` +
        `be an integer from ${String(minimum)} to ${String(maximum)}.`,
    );
  }

  return value;
}
