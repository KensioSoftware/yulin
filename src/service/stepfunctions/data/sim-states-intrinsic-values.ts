import { isRecord } from "../../../util/type-guard/record.js";
import type { JSONObject, JSONValue } from "../../../util/type-guard/json.js";
import { SimStatesIntrinsicFailure } from "../error/sim-step-functions.error.js";

const maximumStringLength = 10_000;
const countWords = ["no arguments", "one argument", "two arguments"];

/**
 * The arguments one call of an intrinsic function was given, read as the types
 * the function takes.
 */
export class SimStatesIntrinsicValues {
  readonly #values: readonly JSONValue[];
  readonly #expression: string;

  constructor(values: readonly JSONValue[], expression: string) {
    this.#values = values;
    this.#expression = expression;
  }

  /**
   * How many arguments the call was given.
   */
  get count(): number {
    return this.#values.length;
  }

  /**
   * Refuse a call given any other number of arguments.
   */
  take(count: number): this {
    if (this.count !== count) {
      this.fail(
        `takes ${countWords.at(count) ?? `${String(count)} arguments`} and ` +
          `was given ${String(this.count)}`,
      );
    }

    return this;
  }

  /**
   * Every argument, in order.
   */
  all(): JSONValue[] {
    return [...this.#values];
  }

  value(index: number): JSONValue {
    return this.#values.at(index) ?? null;
  }

  array(index: number): readonly JSONValue[] {
    const value = this.value(index);

    return Array.isArray(value) ? value : this.#needs("an array", index);
  }

  string(index: number): string {
    const value = this.value(index);

    return typeof value === "string" ? value : this.#needs("a string", index);
  }

  /**
   * A string no longer than the functions that encode and hash accept.
   */
  shortString(index: number): string {
    const value = this.string(index);

    if (value.length > maximumStringLength) {
      this.fail(
        `was given ${String(value.length)} characters. It takes up to ${String(
          maximumStringLength,
        )}`,
      );
    }

    return value;
  }

  object(index: number): JSONObject {
    const value = this.value(index);

    return isRecord(value) ? value : this.#needs("an object", index);
  }

  /**
   * A number, rounded to the nearest integer as Step Functions rounds one.
   */
  integer(index: number): number {
    const value = this.value(index);

    return typeof value === "number"
      ? Math.round(value)
      : this.#needs("a number", index);
  }

  /**
   * Fail the call, saying what was wrong with it.
   */
  fail(reason: string): never {
    throw new SimStatesIntrinsicFailure(`${this.#expression} ${reason}.`);
  }

  #needs(type: string, index: number): never {
    return this.fail(`needs ${type} as argument ${String(index + 1)}`);
  }
}
