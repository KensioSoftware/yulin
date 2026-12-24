import { isRecord } from "../../../util/type-guard/record.js";
import { SimEventBridgeValidationException } from "../error/sim-event-bridge.error.js";
import type { SimEventTargetArn } from "./sim-event-target-arn.js";
import { simEventInputTemplateShape } from "./input/sim-event-input-template.js";
import type { SimEventTargetInputProperties } from "./input/sim-event-target-input.js";

/**
 * Whether a template builds an object with a `timestamp` and a `message`.
 */
function buildsLogEvent(template: string): boolean {
  const shape = simEventInputTemplateShape(template);

  return isRecord(shape) && "timestamp" in shape && "message" in shape;
}

/**
 * Refuse what a log group target cannot be written with.
 *
 * It takes no `Input` and no `InputPath`, and its template is an object with a
 * `timestamp` and a `message`.
 */
export function refuseUnusableLogInput(
  arn: SimEventTargetArn,
  target: SimEventTargetInputProperties,
): void {
  if (arn.service !== "logs") {
    return;
  }

  if (target.Input !== undefined || target.InputPath !== undefined) {
    throw new SimEventBridgeValidationException(
      `Invalid parameter: Targets Reason: Input and InputPath are not ` +
        `supported for target ${arn.value}`,
    );
  }

  const template = target.InputTransformer?.InputTemplate;

  if (template !== undefined && !buildsLogEvent(template)) {
    throw new SimEventBridgeValidationException(
      `Invalid parameter: Target InputTransformer Reason: the InputTemplate ` +
        `of a log group target is ` +
        `{"timestamp": <timestamp>, "message": <message>}`,
    );
  }
}

/**
 * The log message in what a template built, which is its `message`.
 */
export function simEventLogMessage(document: unknown): string {
  const message = isRecord(document) ? document["message"] : document;

  return typeof message === "string" ? message : JSON.stringify(message);
}
