import { randomUUID } from "node:crypto";

import { SimFirehoseInvalidArgumentException } from "../error/sim-firehose.error.js";
import { SimFirehoseTimestampPattern } from "./sim-firehose-timestamp-pattern.js";

/**
 * How many characters `!{firehose:random-string}` writes.
 */
const randomStringLength = 11;

/**
 * What a prefix expression is evaluated against.
 */
export interface SimFirehosePrefixContext {
  /**
   * When the oldest record in the Object arrived, read on a clock in the
   * destination's time zone and held in the UTC fields.
   */
  readonly arrivedAt: Date;

  /** Why the records are on the error output, for an error prefix. */
  readonly errorOutputType?: string | undefined;

  /** The partition keys a transformation gave the records. */
  readonly partitionKeys: Readonly<Record<string, string>>;
}

/**
 * The namespaces an expression can name.
 */
export type SimFirehosePrefixNamespace =
  | "timestamp"
  | "firehose"
  | "partitionKeyFromLambda"
  | "partitionKeyFromQuery";

/**
 * One `!{namespace:value}` of a prefix, and how it is written into a key.
 */
export interface SimFirehosePrefixExpression {
  readonly namespace: string;
  readonly value: string;
  readonly write: (context: SimFirehosePrefixContext) => string;
}

/**
 * Read one expression, refusing one Firehose does not evaluate.
 */
export function simFirehosePrefixExpression(
  text: string,
  namespace: string,
  value: string,
): SimFirehosePrefixExpression {
  return { namespace, value, write: writerOf(text, namespace, value) };
}

function writerOf(
  text: string,
  namespace: string,
  value: string,
): SimFirehosePrefixExpression["write"] {
  switch (namespace) {
    case "timestamp": {
      const pattern = new SimFirehoseTimestampPattern(value);

      return ({ arrivedAt }) => pattern.format(arrivedAt);
    }

    case "partitionKeyFromLambda": {
      return ({ partitionKeys }) =>
        new Map(Object.entries(partitionKeys)).get(value) ?? "";
    }

    case "partitionKeyFromQuery": {
      return () => text;
    }

    case "firehose": {
      if (value === "error-output-type") {
        return ({ errorOutputType = "" }) => errorOutputType;
      }

      if (value === "random-string") {
        return () =>
          randomUUID().replaceAll("-", "").slice(0, randomStringLength);
      }
    }
  }

  throw new SimFirehoseInvalidArgumentException(
    `The prefix expression ${text} is not one Firehose evaluates`,
  );
}
