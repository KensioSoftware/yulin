import type { SimEcsTargetParametersType } from "../../ecs/target/sim-ecs-target-parameters.js";
import { SimEventBridgeValidationException } from "../error/sim-event-bridge.error.js";
import type { SimEventBridgeEnvelope } from "../event/sim-event-bridge-event.js";
import {
  isSimEventJsonPath,
  simEventJsonPathValue,
} from "./input/sim-event-json-path.js";
import type { SimEventTargetArn } from "./sim-event-target-arn.js";

/**
 * The `SqsParameters` of a target.
 */
export interface SimEventTargetSqsParametersType {
  readonly MessageGroupId?: string | undefined;
}

/**
 * The `KinesisParameters` of a target.
 */
export interface SimEventTargetKinesisParametersType {
  readonly PartitionKeyPath?: string | undefined;
}

/**
 * The parameters a target carries for one service.
 */
export interface SimEventTargetParametersProperties {
  readonly SqsParameters?: SimEventTargetSqsParametersType | undefined;
  readonly KinesisParameters?: SimEventTargetKinesisParametersType | undefined;
  readonly EcsParameters?: SimEcsTargetParametersType | undefined;
}

/**
 * Refuse parameters written for a service the target does not name.
 */
export function refuseMisplacedParameters(
  arn: SimEventTargetArn,
  target: SimEventTargetParametersProperties,
): void {
  const written = [
    ["SqsParameters", "sqs", target.SqsParameters],
    ["KinesisParameters", "kinesis", target.KinesisParameters],
    ["EcsParameters", "ecs", target.EcsParameters],
  ] as const;

  for (const [name, service, parameters] of written) {
    if (parameters !== undefined && arn.service !== service) {
      throw new SimEventBridgeValidationException(
        `Invalid parameter: Targets Reason: ${name} is not supported for ` +
          `target ${arn.value}`,
      );
    }
  }
}

/**
 * The value a path finds, as the text a key or a group id has to be.
 */
function textAt(
  envelope: SimEventBridgeEnvelope,
  path: string,
): string | undefined {
  const value = simEventJsonPathValue(envelope, path);

  if (value === undefined || value === null) {
    return undefined;
  }

  return typeof value === "string" ? value : JSON.stringify(value);
}

/**
 * The message group a queue target sends an event to.
 *
 * A `MessageGroupId` written as a JSON path is read out of the event.
 */
export function simEventMessageGroupId(
  target: SimEventTargetParametersProperties,
  envelope: SimEventBridgeEnvelope,
): string | undefined {
  const written = target.SqsParameters?.MessageGroupId;

  return written !== undefined && isSimEventJsonPath(written)
    ? textAt(envelope, written)
    : written;
}

/**
 * The partition key a stream target puts an event under.
 *
 * This is the event id where the target names no path, or names one the event
 * has nothing at.
 */
export function simEventPartitionKey(
  target: SimEventTargetParametersProperties,
  envelope: SimEventBridgeEnvelope,
): string {
  const path = target.KinesisParameters?.PartitionKeyPath;

  return (
    (path === undefined ? undefined : textAt(envelope, path)) ?? envelope.id
  );
}
