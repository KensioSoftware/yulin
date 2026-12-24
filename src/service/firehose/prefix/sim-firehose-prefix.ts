import { SimFirehoseInvalidArgumentException } from "../error/sim-firehose.error.js";
import {
  type SimFirehosePrefixContext,
  type SimFirehosePrefixExpression,
  type SimFirehosePrefixNamespace,
  simFirehosePrefixExpression,
} from "./sim-firehose-prefix-expression.js";

const expressionPattern = /!\{(?<namespace>[^:\}]*):?(?<value>[^\}]*)\}/gv;

/**
 * An S3 prefix as a destination declares it, with the `!{namespace:value}`
 * expressions Firehose evaluates for each Object.
 *
 * `!{partitionKeyFromQuery:...}` is written into the key as it stands. Its
 * value comes from a jq query over the record, which is not simulated.
 */
export class SimFirehosePrefix {
  readonly #text: string;
  readonly #expressions: readonly SimFirehosePrefixExpression[];

  constructor(text: string) {
    this.#text = text;
    this.#expressions = text
      .matchAll(expressionPattern)
      .map((match) =>
        simFirehosePrefixExpression(
          match[0],
          match.groups?.["namespace"] ?? "",
          match.groups?.["value"] ?? "",
        ),
      )
      .toArray();

    if (text.replaceAll(expressionPattern, "").includes("!{")) {
      throw new SimFirehoseInvalidArgumentException(
        `The prefix ${text} has an expression with no closing brace`,
      );
    }
  }

  /**
   * Whether the prefix holds any expression at all.
   */
  get hasExpressions(): boolean {
    return this.#expressions.length > 0;
  }

  /**
   * Whether an expression of this prefix is in a namespace.
   */
  uses(...namespaces: readonly SimFirehosePrefixNamespace[]): boolean {
    const names: readonly string[] = namespaces;

    return this.#expressions.some((expression) =>
      names.includes(expression.namespace),
    );
  }

  /**
   * Whether the prefix says where the error output type goes.
   */
  get writesErrorOutputType(): boolean {
    return this.#expressions.some(
      (expression) => expression.value === "error-output-type",
    );
  }

  /**
   * The partition keys the prefix takes from a transformation.
   */
  get partitionKeysFromLambda(): readonly string[] {
    return this.#expressions
      .filter(({ namespace }) => namespace === "partitionKeyFromLambda")
      .map(({ value }) => value);
  }

  /**
   * Write the prefix for one Object.
   */
  evaluate(context: SimFirehosePrefixContext): string {
    const remaining = [...this.#expressions];

    return this.#text.replaceAll(
      expressionPattern,
      (expression) => remaining.shift()?.write(context) ?? expression,
    );
  }
}
