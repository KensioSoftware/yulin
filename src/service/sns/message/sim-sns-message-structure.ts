import { isRecord } from "../../../util/type-guard/record.js";
import { SimSnsInvalidParameterException } from "../error/sim-sns.error.js";
import { simSnsHasDuplicateKeys } from "./sim-sns-duplicate-keys.js";

const jsonStructure = "json";

const defaultKey = "default";

/**
 * The message a publish carries for each protocol.
 */
export class SimSnsMessageStructure {
  private readonly bodies: ReadonlyMap<string, string>;
  private readonly fallback: string;

  private constructor(bodies: ReadonlyMap<string, string>, fallback: string) {
    this.bodies = bodies;
    this.fallback = fallback;
  }

  /**
   * Read the message of a publish with `MessageStructure` set to `json`, or
   * nothing for a publish sending every protocol the same message.
   *
   * Real SNS requires a `default` string and refuses a repeated key. It
   * ignores a key it knows no protocol for and a value that is not a string.
   */
  static of(
    structure: string | undefined,
    message: string | undefined,
  ): SimSnsMessageStructure | undefined {
    if (structure === undefined) {
      return undefined;
    }

    if (structure !== jsonStructure) {
      throw invalid(`the only structure is json, and this one is ${structure}`);
    }

    const bodies = new Map(
      Object.entries(parsed(message)).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
    const fallback = bodies.get(defaultKey);

    if (fallback === undefined) {
      throw invalid("No default entry in JSON message body");
    }

    return new this(bodies, fallback);
  }

  /**
   * The message an endpoint of a protocol receives.
   */
  bodyFor(protocol: string): string {
    return this.bodies.get(protocol) ?? this.fallback;
  }
}

function parsed(message = ""): Record<string, unknown> {
  let document: unknown;

  try {
    document = JSON.parse(message);
  } catch {
    throw invalid("JSON message body failed to parse");
  }

  if (!isRecord(document)) {
    throw invalid("JSON message body failed to parse");
  }

  if (simSnsHasDuplicateKeys(message)) {
    throw invalid("JSON message body names a key twice");
  }

  return document;
}

function invalid(reason: string): Error {
  return new SimSnsInvalidParameterException(
    `Invalid parameter: Message Structure - ${reason}`,
  );
}
