import { SimFirehoseInvalidArgumentException } from "../error/sim-firehose.error.js";
import { SimFirehosePrefix } from "./sim-firehose-prefix.js";
import { SimFirehoseTimeZone } from "./sim-firehose-time-zone.js";

/**
 * The date path Firehose puts after a prefix that says nothing about time.
 */
const defaultDatePath = "!{timestamp:yyyy/MM/dd/HH}/";

interface SimFirehoseObjectPrefixesInput {
  readonly prefix: string | undefined;
  readonly errorOutputPrefix: string | undefined;
  readonly customTimeZone: string | undefined;
  readonly dynamicPartitioning: boolean;
}

/**
 * The two prefixes of one S3 destination, evaluated for each Object.
 *
 * Delivered records go under the `Prefix` and records that failed go under the
 * `ErrorOutputPrefix`. The dates in both come from the arrival of the oldest
 * record in the Object.
 */
export class SimFirehoseObjectPrefixes {
  readonly #records: SimFirehosePrefix;
  readonly #errors: SimFirehosePrefix;
  readonly #zone: SimFirehoseTimeZone;

  constructor(input: SimFirehoseObjectPrefixesInput) {
    const { prefix = "", errorOutputPrefix = prefix } = input;
    const declared = new SimFirehosePrefix(prefix);

    assertPrefix(declared, input);

    this.#zone = new SimFirehoseTimeZone(
      input.customTimeZone === "" ? undefined : input.customTimeZone,
    );
    this.#records = declared.uses("timestamp")
      ? declared
      : new SimFirehosePrefix(`${prefix}${defaultDatePath}`);
    this.#errors = errorPrefixOf(errorOutputPrefix);
  }

  /**
   * The partition keys a record needs before it can be put under the prefix.
   */
  get requiredPartitionKeys(): readonly string[] {
    return this.#records.partitionKeysFromLambda;
  }

  /**
   * Whether a record has no value for a partition key the prefix takes.
   */
  lacksPartitionKey(
    partitionKeys: Readonly<Record<string, string>> = {},
  ): boolean {
    const values = new Map(Object.entries(partitionKeys));

    return this.requiredPartitionKeys.some(
      (key) => (values.get(key) ?? "") === "",
    );
  }

  /**
   * What a clock in the destination's time zone reads at an instant, held in
   * the UTC fields.
   */
  wallClockAt(instant: Date): Date {
    return this.#zone.wallClockAt(instant);
  }

  /**
   * Where an Object of delivered records goes.
   */
  forRecords(
    arrivedAt: Date,
    partitionKeys: Readonly<Record<string, string>>,
  ): string {
    return this.#records.evaluate({
      arrivedAt: this.#zone.wallClockAt(arrivedAt),
      partitionKeys,
    });
  }

  /**
   * Where an Object of failed records goes.
   */
  forErrors(arrivedAt: Date, errorOutputType: string): string {
    return this.#errors.evaluate({
      arrivedAt: this.#zone.wallClockAt(arrivedAt),
      errorOutputType,
      partitionKeys: {},
    });
  }
}

/**
 * Refuse a `Prefix` Firehose would refuse.
 */
function assertPrefix(
  prefix: SimFirehosePrefix,
  input: SimFirehoseObjectPrefixesInput,
): void {
  const partitioned = prefix.uses(
    "partitionKeyFromLambda",
    "partitionKeyFromQuery",
  );

  if (prefix.writesErrorOutputType) {
    throw new SimFirehoseInvalidArgumentException(
      "Prefix cannot contain !{firehose:error-output-type}, which belongs in " +
        "ErrorOutputPrefix",
    );
  }

  if (partitioned !== input.dynamicPartitioning) {
    throw new SimFirehoseInvalidArgumentException(
      partitioned
        ? "Prefix takes a partition key without dynamic partitioning enabled"
        : "Prefix takes no partition key with dynamic partitioning enabled",
    );
  }

  if (prefix.hasExpressions && input.errorOutputPrefix === undefined) {
    throw new SimFirehoseInvalidArgumentException(
      "ErrorOutputPrefix is required when Prefix contains expressions",
    );
  }
}

/**
 * The prefix failed records go under.
 *
 * One with no expressions has the error output type and the date path put
 * after it, which is what Firehose does with the `Prefix` when there is no
 * `ErrorOutputPrefix` at all.
 */
function errorPrefixOf(text: string): SimFirehosePrefix {
  const declared = new SimFirehosePrefix(text);

  if (!declared.hasExpressions) {
    return new SimFirehosePrefix(
      `${text}!{firehose:error-output-type}/${defaultDatePath}`,
    );
  }

  if (declared.uses("partitionKeyFromLambda", "partitionKeyFromQuery")) {
    throw new SimFirehoseInvalidArgumentException(
      "ErrorOutputPrefix cannot take a partition key",
    );
  }

  if (!declared.writesErrorOutputType) {
    throw new SimFirehoseInvalidArgumentException(
      "ErrorOutputPrefix contains expressions, and has to contain " +
        "!{firehose:error-output-type} among them",
    );
  }

  return declared;
}
