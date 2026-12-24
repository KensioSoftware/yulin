import { isRecord } from "../../../../util/type-guard/record.js";
import { SimEventBridgeValidationException } from "../../error/sim-event-bridge.error.js";
import type { SimEventBridgeEnvelope } from "../../event/sim-event-bridge-event.js";
import { filledSimEventInputTemplate } from "./sim-event-input-template.js";
import {
  simEventJsonPathValue,
  simEventMaximumPathLength,
} from "./sim-event-json-path.js";

const maximumVariables = 100;

const maximumTemplateLength = 8192;

/**
 * The names EventBridge keeps for the variables it defines itself.
 */
const reservedName = /^aws\./iu;

/**
 * What a variable of an `InputPathsMap` can be called.
 */
const variableName = /^[\w-]{1,256}$/u;

/**
 * An `InputTransformer`, as a target request carries it.
 */
export interface SimEventInputTransformerType {
  readonly InputPathsMap?: Readonly<Record<string, string>> | undefined;
  readonly InputTemplate?: string | undefined;
}

/**
 * What a target's input is built from.
 */
export interface SimEventTargetInputSource {
  readonly envelope: SimEventBridgeEnvelope;
  readonly ruleArn: string;
  readonly ruleName: string;

  /** When the event reached the bus. */
  readonly receivedAt: Date;
}

/**
 * The variables EventBridge defines for every template.
 */
function reservedVariables(
  source: SimEventTargetInputSource,
): readonly (readonly [string, unknown])[] {
  const { detail: _detail, ...withoutDetail } = source.envelope;

  return [
    ["aws.events.rule-arn", source.ruleArn],
    ["aws.events.rule-name", source.ruleName],
    ["aws.events.event.ingestion-time", source.receivedAt.toISOString()],
    ["aws.events.event", withoutDetail],
    ["aws.events.event.json", source.envelope],
  ];
}

function refusal(reason: string): SimEventBridgeValidationException {
  return new SimEventBridgeValidationException(
    `Invalid parameter: Target InputTransformer Reason: ${reason}`,
  );
}

/**
 * Read an `InputPathsMap`.
 *
 * EventBridge holds a path to a length and does not check what it says.
 */
function pathsIn(paths: unknown): readonly (readonly [string, string])[] {
  if (!isRecord(paths)) {
    throw refusal("InputPathsMap is an object of names and JSON paths");
  }

  const read = Object.entries(paths);

  if (read.length > maximumVariables) {
    throw refusal(
      `InputPathsMap defines at most ${String(maximumVariables)} variables`,
    );
  }

  return read.map(([name, path]) => {
    if (reservedName.test(name)) {
      throw refusal(`the variable name ${name} is reserved for EventBridge`);
    }

    if (!variableName.test(name)) {
      throw refusal(
        `the variable name ${name} is 1 to 256 letters, numbers, hyphens ` +
          `and underscores`,
      );
    }

    if (typeof path !== "string" || path.length > simEventMaximumPathLength) {
      throw refusal(
        `the variable ${name} is defined with a JSON path of at most ` +
          `${String(simEventMaximumPathLength)} characters`,
      );
    }

    return [name, path];
  });
}

/**
 * Builds what a target receives out of parts of the event.
 */
export class SimEventInputTransformer {
  /**
   * The template as it was written, before any variable goes into it.
   */
  public readonly template: string;

  private readonly paths: readonly (readonly [string, string])[];

  constructor(transformer: SimEventInputTransformerType) {
    const { InputTemplate: template, InputPathsMap: paths = {} } = transformer;

    if (typeof template !== "string" || template === "") {
      throw refusal("InputTemplate is required");
    }

    if (template.length > maximumTemplateLength) {
      throw refusal(
        `InputTemplate is at most ${String(maximumTemplateLength)} characters`,
      );
    }

    this.template = template;
    this.paths = pathsIn(paths);
  }

  /**
   * The text the target receives for one event.
   */
  textFor(source: SimEventTargetInputSource): string {
    return filledSimEventInputTemplate(
      this.template,
      new Map([
        ...this.paths.map(
          ([name, path]) =>
            [name, simEventJsonPathValue(source.envelope, path)] as const,
        ),
        ...reservedVariables(source),
      ]),
    );
  }
}
