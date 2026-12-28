import type { SimLambdaEventSourceConcurrency } from "./sim-lambda-event-source-concurrency.js";
import type { SimLambdaStreamDestinationConfiguration } from "./sim-lambda-stream-destination-config.js";
import type { SimLambdaDestinationTargets } from "../destination/sim-lambda-destination-targets.js";
import { SimLambdaNoDestinationTargets } from "../destination/sim-lambda-destination-targets.js";
import { randomUUID } from "node:crypto";

import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import type {
  SimLambdaFilterCriteria,
  SimLambdaFilterCriteriaInput,
} from "./filter/sim-lambda-filter-criteria.js";
import {
  type SimLambdaEventSourceMappingUpdate,
  simLambdaEventSourceMappingNext,
} from "./sim-lambda-event-source-mapping-update.js";
import type { SimLambdaFunctionArn } from "../function/sim-lambda-function-configuration.js";
import type {
  SimLambdaStreamRetryLimits,
  SimLambdaStreamRetryLimitsConfiguration,
} from "./sim-lambda-stream-retry-limits.js";
import type {
  SimLambdaEventSourceStart,
  SimLambdaEventSourceStartingPosition,
} from "./sim-lambda-event-source-starting-position.js";

/**
 * Event source mapping ARNs address the mapping by its UUID.
 */
export type SimLambdaEventSourceMappingArn =
  `arn:aws:lambda:${string}:${string}:event-source-mapping:${string}`;

/**
 * The response types a mapping can be told the function reports.
 *
 * Only the batch item failure one exists on real Lambda.
 */
export type SimLambdaFunctionResponseType = "ReportBatchItemFailures";

/**
 * The lifecycle states an event source mapping reports.
 *
 * A mapping is Creating until the simulation has caught up with it, then either
 * Enabled or Disabled, as on real Lambda. An update passes through Updating,
 * Enabling or Disabling on its way to one of those two. Deleting is left out,
 * because a deleted mapping is gone by the time anything could ask about it.
 */
export type SimLambdaEventSourceMappingState =
  | "Creating"
  | "Enabled"
  | "Disabled"
  | "Updating"
  | "Enabling"
  | "Disabling";

interface SimLambdaEventSourceMappingProperties {
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly eventSourceArn: string;
  readonly functionName: string;
  readonly qualifier?: string | undefined;
  readonly functionArn: SimLambdaFunctionArn;
  readonly batchSize: number;
  readonly batchingWindowSeconds?: number | undefined;
  readonly start?: SimLambdaEventSourceStart | undefined;
  readonly enabled?: boolean | undefined;
  readonly functionResponseTypes?:
    | readonly SimLambdaFunctionResponseType[]
    | undefined;
  readonly streamRetryLimits?: SimLambdaStreamRetryLimits | undefined;
  readonly destinationConfig?:
    | SimLambdaStreamDestinationConfiguration
    | undefined;
  readonly destinations?: SimLambdaDestinationTargets | undefined;
  readonly filterCriteria?: SimLambdaFilterCriteria | undefined;
  readonly concurrency?: SimLambdaEventSourceConcurrency | undefined;
  readonly createdAt: Date;
}

/**
 * The AWS-shaped configuration of an event source mapping, as the
 * CreateEventSourceMapping, GetEventSourceMapping, ListEventSourceMappings and
 * DeleteEventSourceMapping responses all report it.
 */
export interface SimLambdaEventSourceMappingConfiguration
  extends
    Partial<SimLambdaStreamRetryLimitsConfiguration>,
    SimLambdaEventSourceConcurrency {
  readonly DestinationConfig?:
    | SimLambdaStreamDestinationConfiguration
    | undefined;
  readonly UUID: string;
  readonly EventSourceMappingArn: SimLambdaEventSourceMappingArn;
  readonly EventSourceArn: string;
  readonly FunctionArn: SimLambdaFunctionArn;
  readonly BatchSize: number;
  readonly StartingPosition?: SimLambdaEventSourceStartingPosition | undefined;
  readonly StartingPositionTimestamp?: Date | undefined;
  readonly MaximumBatchingWindowInSeconds: number;
  readonly FunctionResponseTypes: readonly SimLambdaFunctionResponseType[];
  readonly FilterCriteria?: SimLambdaFilterCriteriaInput | undefined;
  readonly State: SimLambdaEventSourceMappingState;
  readonly StateTransitionReason: string;
  readonly LastModified: Date;
}

/**
 * One simulated Lambda event source mapping, from an event source to a
 * function.
 *
 * The mapping holds what polling is done with rather than doing the polling: a
 * poller reads the batch size and the response types from here, and the mapping
 * stays the piece of state a Get or List reports. What a batch size may be is
 * the event source's rule, so the mapping is given one rather than defaulting
 * it.
 */
export class SimLambdaEventSourceMapping {
  public readonly destinations: SimLambdaDestinationTargets;
  public readonly uuid: string = randomUUID();
  public readonly eventSourceArn: string;

  /**
   * The function this mapping delivers to. Read on every poll, so an update
   * moving the mapping onto another function applies from the next batch on.
   */
  public functionName: string;

  /**
   * The version or alias this mapping delivers to, if it was created with one.
   *
   * It is resolved on every poll rather than at creation, so an alias moved to
   * another version moves what the mapping delivers to.
   */
  public qualifier: string | undefined;

  public functionArn: SimLambdaFunctionArn;

  /**
   * How many records one delivery carries at most. Read on every poll, so an
   * update applies from the next batch on.
   */
  public batchSize: number;
  /** How long a partial batch waits to fill, read on every poll. */
  public batchingWindowSeconds: number;
  /**
   * Where this mapping started reading, for a source that has a choice.
   *
   * A queue mapping has none, because a queue only has a front.
   */
  public readonly start: SimLambdaEventSourceStart | undefined;
  public functionResponseTypes: readonly SimLambdaFunctionResponseType[];

  /**
   * The filters a record has to match before it is delivered, if this mapping
   * was created with any.
   *
   * A mapping with none delivers every record its source hands it. Read on
   * every delivery, so an update applies from the next batch on.
   */
  public filterCriteria: SimLambdaFilterCriteria | undefined;

  /** How many batches may be in flight at once, for a Get to report. */
  public concurrency: SimLambdaEventSourceConcurrency;

  /**
   * When this mapping stops delivering a batch its function keeps failing, for
   * a source that leaves the counting to the mapping.
   *
   * A queue mapping has none, because a message the function never handles is
   * the queue's own problem once the batch comes back.
   */
  public readonly streamRetryLimits: SimLambdaStreamRetryLimits | undefined;

  private destinationConfig:
    | SimLambdaStreamDestinationConfiguration
    | undefined;
  private readonly accountRegionScope: SimAwsAccountRegionScope;
  private enabled: boolean;
  private lastModified: Date;
  #state: SimLambdaEventSourceMappingState = "Creating";

  constructor(properties: SimLambdaEventSourceMappingProperties) {
    this.destinationConfig = properties.destinationConfig;
    this.destinations =
      properties.destinations ?? new SimLambdaNoDestinationTargets();
    this.accountRegionScope = properties.accountRegionScope;
    this.eventSourceArn = properties.eventSourceArn;
    this.functionName = properties.functionName;
    this.qualifier = properties.qualifier;
    this.functionArn = properties.functionArn;
    this.batchSize = properties.batchSize;
    this.batchingWindowSeconds = properties.batchingWindowSeconds ?? 0;
    this.start = properties.start;
    // Copied rather than held, so a caller keeping the list it passed in
    // cannot change what this mapping does with a batch afterwards.
    this.functionResponseTypes = [...(properties.functionResponseTypes ?? [])];
    this.streamRetryLimits = properties.streamRetryLimits;
    this.filterCriteria = properties.filterCriteria;
    this.concurrency = properties.concurrency ?? {};
    this.enabled = properties.enabled ?? true;
    this.lastModified = properties.createdAt;
  }

  /** The configured failure queue or topic ARN. */
  get failureDestinationArn(): string | undefined {
    return this.destinationConfig?.OnFailure?.Destination;
  }

  /** The ARN naming this mapping. */
  get arn(): SimLambdaEventSourceMappingArn {
    const { regionName, accountId } = this.accountRegionScope;

    return `arn:aws:lambda:${regionName}:${accountId}:event-source-mapping:${this.uuid}`;
  }

  /** The state this mapping is in. */
  get state(): SimLambdaEventSourceMappingState {
    return this.#state;
  }

  /**
   * Whether this mapping is polling its event source.
   *
   * A mapping still being created is not, as on real Lambda, where a mapping
   * starts delivering once it reaches the Enabled state.
   */
  get isPolling(): boolean {
    return this.#state === "Enabled";
  }

  /**
   * Whether the function reports its own batch item failures.
   */
  get reportsBatchItemFailures(): boolean {
    return this.functionResponseTypes.includes("ReportBatchItemFailures");
  }

  /**
   * Finish creating this mapping, as real Lambda does asynchronously.
   */
  activate(): Promise<void> {
    this.#state = this.enabled ? "Enabled" : "Disabled";

    return Promise.resolve();
  }

  /**
   * Apply an UpdateEventSourceMapping request. The mapping stops polling until
   * `activate` settles it, as real Lambda passes through a state of its own
   * while it rolls a change out.
   */
  update(update: SimLambdaEventSourceMappingUpdate): void {
    const next = simLambdaEventSourceMappingNext(this, this.enabled, update);

    this.batchSize = next.batchSize;
    this.batchingWindowSeconds = next.batchingWindowSeconds;
    this.filterCriteria = next.filterCriteria;
    this.functionResponseTypes = [
      ...(update.functionResponseTypes ?? this.functionResponseTypes),
    ];
    this.destinationConfig = update.destinationConfig ?? this.destinationConfig;
    this.concurrency = update.concurrency ?? this.concurrency;
    this.streamRetryLimits?.apply(update.retryLimits ?? {});

    const target = update.target ?? this;
    this.functionName = target.functionName;
    this.qualifier = target.qualifier;
    this.functionArn = target.functionArn;
    this.lastModified = update.updatedAt;
    this.#state = next.state;
    this.enabled = next.enabled;
  }

  /**
   * The AWS-like configuration for this mapping.
   */
  configuration(): SimLambdaEventSourceMappingConfiguration {
    return {
      DestinationConfig: structuredClone(this.destinationConfig),
      UUID: this.uuid,
      EventSourceMappingArn: this.arn,
      EventSourceArn: this.eventSourceArn,
      FunctionArn: this.functionArn,
      BatchSize: this.batchSize,
      StartingPosition: this.start?.position,
      StartingPositionTimestamp: this.start?.timestamp,
      MaximumBatchingWindowInSeconds: this.batchingWindowSeconds,
      // Real Lambda reports both failed-batch limits for a stream mapping and
      // neither for a queue one, so a mapping with no limits to keep leaves
      // them out rather than reporting a limit it does not have.
      ...this.streamRetryLimits?.configuration(),
      ...structuredClone(this.concurrency),
      FunctionResponseTypes: this.functionResponseTypes,
      // A mapping without filters reports none, as real Lambda does.
      FilterCriteria: this.filterCriteria?.configuration(),
      State: this.#state,
      StateTransitionReason: "USER_INITIATED",
      LastModified: this.lastModified,
    };
  }
}
