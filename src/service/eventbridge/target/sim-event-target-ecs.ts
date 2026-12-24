import {
  SimEcsTargetTask,
  type SimEcsTargetTaskProperties,
} from "../../ecs/target/sim-ecs-target-task.js";
import { SimEventBridgeTargetInputInvalid } from "../error/sim-event-bridge-delivery.error.js";
import { SimEventBridgeValidationException } from "../error/sim-event-bridge.error.js";
import type { SimEventTargetArn } from "./sim-event-target-arn.js";
import type { SimEventTargetInputProperties } from "./input/sim-event-target-input.js";

/**
 * What a target request says about running a task.
 */
type SimEventTargetTaskProperties = SimEcsTargetTaskProperties &
  SimEventTargetInputProperties;

/**
 * How this reports a target that could never run the task it describes.
 */
function refuse(reason: string): Error {
  return new SimEventBridgeValidationException(
    `Invalid parameter: Targets Reason: ${reason}`,
  );
}

/**
 * How this reports an event the target's input makes no overrides from.
 *
 * Sending the same event again would build the same input.
 */
function refuseInput(reason: string): Error {
  return new SimEventBridgeTargetInputInvalid(reason);
}

/**
 * Refuse a target naming a cluster and no task that could run in it.
 *
 * The refusal comes when the target is added, ahead of any matching event.
 */
export function refuseUnrunnableTask(
  arn: SimEventTargetArn,
  target: SimEventTargetTaskProperties,
): void {
  if (arn.service === "ecs") {
    SimEcsTargetTask.of(target, refuse);
  }
}

/**
 * The task a target runs for one event.
 *
 * The target's input is what the task overrides. A target with no input of its
 * own overrides nothing, since an event envelope is not a set of overrides.
 */
export function simEventTargetTask(
  target: SimEventTargetTaskProperties,
  input: string,
): SimEcsTargetTask {
  const hasInput =
    target.Input !== undefined ||
    target.InputPath !== undefined ||
    target.InputTransformer !== undefined;

  if (hasInput && input === "") {
    throw refuseInput(
      "Target Input names the overrides an ECS task runs with, and this one " +
        "came out empty",
    );
  }

  return SimEcsTargetTask.of(
    {
      EcsParameters: target.EcsParameters,
      Input: hasInput ? input : undefined,
    },
    refuseInput,
  );
}
