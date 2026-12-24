import { SimEventBridgeValidationException } from "../../error/sim-event-bridge.error.js";
import {
  SimEventInputTransformer,
  type SimEventInputTransformerType,
  type SimEventTargetInputSource,
} from "./sim-event-input-transformer.js";
import {
  simEventJsonPathValue,
  simEventMaximumPathLength,
} from "./sim-event-json-path.js";

/**
 * The three ways a target says what it receives.
 */
export interface SimEventTargetInputProperties {
  readonly Input?: string | undefined;
  readonly InputPath?: string | undefined;
  readonly InputTransformer?: SimEventInputTransformerType | undefined;
}

/**
 * How a target's text is built for one event.
 */
export type SimEventTargetInput = (source: SimEventTargetInputSource) => string;

/**
 * Read a target's fixed input, which has to be JSON.
 *
 * Real EventBridge sends the value as written. A target with an `Input` of
 * `"hello"` receives the JSON string in place of the event.
 */
function fixedInput(input: string): SimEventTargetInput {
  try {
    JSON.parse(input);
  } catch {
    throw new SimEventBridgeValidationException(
      `Invalid parameter: Target Input Reason: the input is not valid JSON`,
    );
  }

  return () => input;
}

/**
 * Send the part of the event a path finds, or `null` where it finds nothing.
 */
function inputAtPath(path: string): SimEventTargetInput {
  if (path.length > simEventMaximumPathLength) {
    throw new SimEventBridgeValidationException(
      `Invalid parameter: Target InputPath Reason: a path is at most ` +
        `${String(simEventMaximumPathLength)} characters`,
    );
  }

  return ({ envelope }) =>
    JSON.stringify(simEventJsonPathValue(envelope, path) ?? null);
}

const wholeEvent: SimEventTargetInput = ({ envelope }) =>
  JSON.stringify(envelope);

/**
 * Read what a target receives, which is the whole event unless it says
 * otherwise.
 */
export function simEventTargetInput(
  target: SimEventTargetInputProperties,
): SimEventTargetInput {
  const { Input: input, InputPath: path, InputTransformer } = target;
  const written = [input, path, InputTransformer].filter(
    (value) => value !== undefined,
  );

  if (written.length > 1) {
    throw new SimEventBridgeValidationException(
      "Invalid parameter: Targets Reason: a target takes only one of Input, " +
        "InputPath and InputTransformer",
    );
  }

  if (input !== undefined) {
    return fixedInput(input);
  }

  if (path !== undefined) {
    return inputAtPath(path);
  }

  if (InputTransformer !== undefined) {
    const transformer = new SimEventInputTransformer(InputTransformer);

    return (source) => transformer.textFor(source);
  }

  return wholeEvent;
}
