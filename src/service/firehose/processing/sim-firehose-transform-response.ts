import { isRecord } from "../../../util/type-guard/record.js";
import type { SimFirehoseRecord } from "../delivery/sim-firehose-record.js";
import {
  simFirehoseDuplicatedRecordId,
  simFirehoseJsonProcessingError,
  simFirehoseMissingRecordId,
  simFirehoseProcessingFailedStatus,
  type SimFirehoseProcessingError,
} from "./sim-firehose-transform-error.js";

/**
 * What a transformation made of one record: the record to deliver, an error, or
 * nothing for a record it dropped.
 */
type SimFirehoseTransformOutcome =
  | SimFirehoseRecord
  | SimFirehoseProcessingError
  | undefined;

const keyValueTypes = new Set(["string", "number", "boolean"]);

/**
 * What a transformation function answered with.
 *
 * A function answers for every record it was given, by `recordId`. Each answer
 * has a `result` saying to deliver the record, to drop it, or to treat it as
 * failed. The records come back in the order they went in whatever order the
 * function answered in.
 */
export class SimFirehoseTransformResponse {
  /**
   * What was wrong with the response as a whole, which fails every record.
   */
  public readonly error: SimFirehoseProcessingError | undefined;

  readonly #answers = new Map<unknown, Readonly<Record<string, unknown>>>();

  constructor(payload: Uint8Array | undefined) {
    const records = returnedRecords(payload);
    const answers = records ?? [];

    for (const answer of answers) {
      this.#answers.set(answer["recordId"], answer);
    }

    if (records === undefined) {
      this.error = simFirehoseJsonProcessingError;
    } else if (this.#answers.size < records.length) {
      this.error = simFirehoseDuplicatedRecordId;
    }
  }

  /**
   * What the function made of one record.
   */
  outcomeOf(record: SimFirehoseRecord): SimFirehoseTransformOutcome {
    const answer = this.#answers.get(record.recordId);

    if (answer === undefined) {
      return simFirehoseMissingRecordId;
    }

    const { result, data } = answer;

    if (result === "Dropped") {
      return undefined;
    }

    if (result === "ProcessingFailed") {
      return simFirehoseProcessingFailedStatus;
    }

    if (result !== "Ok" || typeof data !== "string") {
      return simFirehoseJsonProcessingError;
    }

    return {
      ...record,
      data: Uint8Array.from(Buffer.from(data, "base64")),
      partitionKeys: partitionKeysOf(answer["metadata"]),
    };
  }
}

/**
 * The records a payload carries, or undefined for one that carries none
 * Firehose could read.
 */
function returnedRecords(
  payload: Uint8Array | undefined,
): readonly Readonly<Record<string, unknown>>[] | undefined {
  let parsed: unknown;

  try {
    parsed = JSON.parse(new TextDecoder().decode(payload));
  } catch {
    return undefined;
  }

  const records: unknown = isRecord(parsed) ? parsed["records"] : undefined;

  return Array.isArray(records) && records.every((record) => isRecord(record))
    ? records
    : undefined;
}

/**
 * The partition keys a function gave a record.
 *
 * Only text, a number or a boolean is a value. Anything else is left out, and
 * the record reads as one with no value for the key.
 */
function partitionKeysOf(metadata: unknown): Readonly<Record<string, string>> {
  const keys = isRecord(metadata) ? metadata["partitionKeys"] : undefined;

  return isRecord(keys)
    ? Object.fromEntries(
        Object.entries(keys)
          .filter(([, value]) => keyValueTypes.has(typeof value))
          .map(([key, value]) => [key, String(value)]),
      )
    : {};
}
