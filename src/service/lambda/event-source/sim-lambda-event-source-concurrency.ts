import { isRecord } from "../../../util/type-guard/record.js";
import {
  SimLambdaInvalidParameterValueException,
  SimLambdaValidationException,
} from "../error/sim-lambda.error.js";

/**
 * The concurrency settings a mapping is given, as a request names them.
 */
export interface SimLambdaEventSourceConcurrencyInput {
  readonly ParallelizationFactor?: unknown;
  readonly ScalingConfig?: unknown;
}

/**
 * The concurrency settings a mapping reports. A stream mapping has a
 * parallelization factor, and a queue mapping has a scaling config where one
 * was set.
 */
export interface SimLambdaEventSourceConcurrency {
  readonly ParallelizationFactor?: number;
  readonly ScalingConfig?: { readonly MaximumConcurrency: number };
}

/**
 * Validate the concurrency settings of a mapping, keeping the ones it has
 * already where a request names none.
 *
 * Both settings are ceilings on how many batches are in flight at once. A
 * simulated mapping delivers one batch at a time for each shard or queue, which
 * is within any ceiling, so the settings are held and reported.
 */
export function simLambdaEventSourceConcurrency(
  input: SimLambdaEventSourceConcurrencyInput,
  sourceKind: string,
  current: SimLambdaEventSourceConcurrency = {},
): SimLambdaEventSourceConcurrency {
  const { ParallelizationFactor: factor, ScalingConfig: scaling } = input;

  if (sourceKind === "sqs") {
    refuseOnSource("ParallelizationFactor", factor, "SQS");

    return scaling === undefined ? current : scalingConfigIn(scaling);
  }

  refuseOnSource("ScalingConfig", scaling, "stream");

  return factor === undefined
    ? { ParallelizationFactor: 1, ...current }
    : {
        ParallelizationFactor: wholeNumberIn(factor, {
          field: "parallelizationFactor",
          minimum: 1,
          maximum: 10,
        }),
      };
}

function refuseOnSource(name: string, value: unknown, source: string): void {
  if (value !== undefined) {
    throw new SimLambdaInvalidParameterValueException(
      `${name} is not supported for ${source} event source mappings.`,
    );
  }
}

/**
 * The scaling config a request gives a queue mapping. An empty one removes the
 * ceiling, as on real Lambda.
 */
function scalingConfigIn(value: unknown): SimLambdaEventSourceConcurrency {
  if (!isRecord(value)) {
    throw new SimLambdaValidationException(
      `1 validation error detected: Value '${JSON.stringify(value)}' at ` +
        "'scalingConfig' failed to satisfy constraint: Member must be a structure",
    );
  }

  const maximum = value["MaximumConcurrency"];

  return maximum === undefined
    ? {}
    : {
        ScalingConfig: {
          MaximumConcurrency: wholeNumberIn(maximum, {
            field: "scalingConfig.maximumConcurrency",
            minimum: 2,
            maximum: 1000,
          }),
        },
      };
}

function wholeNumberIn(
  value: unknown,
  range: {
    readonly field: string;
    readonly minimum: number;
    readonly maximum: number;
  },
): number {
  const { field, minimum, maximum } = range;

  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new SimLambdaValidationException(
      `1 validation error detected: Value '${JSON.stringify(value)}' at ` +
        `'${field}' failed to satisfy constraint: Member must be a whole ` +
        `number between ${String(minimum)} and ${String(maximum)}`,
    );
  }

  return value;
}
