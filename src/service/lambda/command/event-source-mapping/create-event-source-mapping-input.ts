import {
  simLambdaStreamDestinationConfig,
  type SimLambdaStreamDestinationConfiguration,
} from "../../event-source/sim-lambda-stream-destination-config.js";
import {
  simLambdaEventSourceConcurrency,
  type SimLambdaEventSourceConcurrency,
} from "../../event-source/sim-lambda-event-source-concurrency.js";
import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import {
  type SimLambdaEventSourceArn,
  simLambdaEventSourceArnOf,
} from "../../event-source/sim-lambda-event-source-arn.js";
import type { SimLambdaFunctionResponseType } from "../../event-source/sim-lambda-event-source-mapping.js";
import { SimLambdaFilterCriteria } from "../../event-source/filter/sim-lambda-filter-criteria.js";
import type { SimLambdaStreamRetryLimits } from "../../event-source/sim-lambda-stream-retry-limits.js";
import type { SimLambdaEventSourceStart } from "../../event-source/sim-lambda-event-source-starting-position.js";
import { SimLambdaInvalidParameterValueException } from "../../error/sim-lambda.error.js";
import { simLambdaFunctionReferenceOf } from "../../function/sim-lambda-function-reference.js";
import {
  enabledIn,
  functionResponseTypesIn,
  requiredString,
} from "./create-event-source-mapping-values.js";
import {
  refuseUnsimulatedInput,
  refuseUnsupportedEventSourceInput,
} from "./create-event-source-mapping-refusals.js";
import type { SimCreateEventSourceMappingCommandInput } from "./event-source-mapping.command.js";

interface SimLambdaEventSourceMappingInputProperties {
  readonly eventSourceArn: SimLambdaEventSourceArn;
  readonly functionName: string;
  readonly qualifier: string | undefined;
  readonly batchSize: number;
  readonly batchingWindowSeconds: number;
  readonly start: SimLambdaEventSourceStart | undefined;
  readonly enabled: boolean;
  readonly functionResponseTypes: readonly SimLambdaFunctionResponseType[];
  readonly destinationConfig:
    | SimLambdaStreamDestinationConfiguration
    | undefined;
  readonly streamRetryLimits: SimLambdaStreamRetryLimits | undefined;
  readonly filterCriteria: SimLambdaFilterCriteria | undefined;
  readonly concurrency: SimLambdaEventSourceConcurrency;
}

/**
 * One checked CreateEventSourceMapping request.
 *
 * Everything the request is refused for is decided here, before a mapping
 * exists: a mapping that cannot poll the way it was asked to would look like a
 * working subscription and deliver nothing.
 *
 * The event source ARN is read first, because what a mapping may ask for
 * depends on the kind of source it names.
 */
export class SimLambdaEventSourceMappingInput {
  public readonly eventSourceArn: SimLambdaEventSourceArn;
  public readonly functionName: string;

  /**
   * The version or alias the request qualified the function name with, if it
   * named one.
   *
   * A mapping onto `orders:live` delivers to the version the alias points at,
   * so the qualifier travels with the name rather than being dropped.
   */
  public readonly qualifier: string | undefined;
  public readonly batchSize: number;
  public readonly batchingWindowSeconds: number;
  public readonly start: SimLambdaEventSourceStart | undefined;
  public readonly enabled: boolean;
  public readonly functionResponseTypes: readonly SimLambdaFunctionResponseType[];

  public readonly destinationConfig:
    | SimLambdaStreamDestinationConfiguration
    | undefined;

  /**
   * When a failed batch stops being delivered again, for a source that leaves
   * the counting to the mapping.
   */
  public readonly streamRetryLimits: SimLambdaStreamRetryLimits | undefined;

  /**
   * The filters this mapping delivers through, if it was created with any.
   */
  public readonly filterCriteria: SimLambdaFilterCriteria | undefined;

  public readonly concurrency: SimLambdaEventSourceConcurrency;

  private constructor(properties: SimLambdaEventSourceMappingInputProperties) {
    this.eventSourceArn = properties.eventSourceArn;
    this.functionName = properties.functionName;
    this.qualifier = properties.qualifier;
    this.batchSize = properties.batchSize;
    this.batchingWindowSeconds = properties.batchingWindowSeconds;
    this.start = properties.start;
    this.enabled = properties.enabled;
    this.functionResponseTypes = properties.functionResponseTypes;
    this.destinationConfig = properties.destinationConfig;
    this.streamRetryLimits = properties.streamRetryLimits;
    this.filterCriteria = properties.filterCriteria;
    this.concurrency = properties.concurrency;
  }

  /**
   * Read a CreateEventSourceMapping request, refusing what this simulation
   * cannot deliver as asked.
   */
  static of(
    input: SimCreateEventSourceMappingCommandInput,
    scope: SimAwsAccountRegionScope,
  ): SimLambdaEventSourceMappingInput {
    const eventSourceArn = eventSourceArnIn(input, scope);

    refuseUnsupportedEventSourceInput(input);
    refuseUnsimulatedInput(input);
    const { batchRules } = eventSourceArn;
    const batchSize = batchRules.sizeIn(input.BatchSize);

    return new this({
      eventSourceArn,
      destinationConfig: simLambdaStreamDestinationConfig(
        input.DestinationConfig,
        eventSourceArn.kind,
      ),
      ...simLambdaFunctionReferenceOf(
        requiredString(input.FunctionName, "functionName"),
      ),
      batchSize,
      batchingWindowSeconds: batchRules.windowIn(
        input.MaximumBatchingWindowInSeconds,
        batchSize,
      ),
      start: eventSourceArn.startingPositionRules.startIn({
        startingPosition: input.StartingPosition,
        startingPositionTimestamp: input.StartingPositionTimestamp,
      }),
      enabled: enabledIn(input.Enabled) ?? true,
      functionResponseTypes: functionResponseTypesIn(input),
      filterCriteria: SimLambdaFilterCriteria.of(
        input.FilterCriteria,
        eventSourceArn.kind,
      ),
      concurrency: simLambdaEventSourceConcurrency(input, eventSourceArn.kind),
      streamRetryLimits: eventSourceArn.retryLimitRules.limitsIn({
        maximumRetryAttempts: input.MaximumRetryAttempts,
        maximumRecordAgeInSeconds: input.MaximumRecordAgeInSeconds,
        bisectBatchOnFunctionError: input.BisectBatchOnFunctionError,
      }),
    });
  }
}

/**
 * The event source an ARN names, refusing one this simulated Lambda cannot
 * poll.
 */
function eventSourceArnIn(
  input: SimCreateEventSourceMappingCommandInput,
  scope: SimAwsAccountRegionScope,
): SimLambdaEventSourceArn {
  const eventSourceArn = simLambdaEventSourceArnOf(
    requiredString(input.EventSourceArn, "eventSourceArn"),
  );

  if (!eventSourceArn.isIn(scope.accountId, scope.regionName)) {
    throw new SimLambdaInvalidParameterValueException(
      `EventSourceArn ${eventSourceArn.value} names Account ` +
        `${eventSourceArn.accountId} in ${eventSourceArn.regionName}, and a ` +
        `function in Account ${scope.accountId} in ${scope.regionName} can ` +
        "only be mapped to an event source in its own Account and Region",
    );
  }

  return eventSourceArn;
}
