import { simCloudWatchMathError } from "./sim-cloudwatch-math-error.js";
import { refuseExtraSimCloudWatchParameters } from "./sim-cloudwatch-math-parameters.js";
import type {
  SimCloudWatchMathNode,
  SimCloudWatchMathOperator,
} from "./sim-cloudwatch-math-node.js";
import {
  type SimCloudWatchMathToken,
  simCloudWatchMathTokens,
} from "./sim-cloudwatch-math-tokens.js";
import { refuseUnsimulatedSimCloudWatchFunction } from "./sim-cloudwatch-math-unsimulated.js";

/** The operators, from the loosest binding to the tightest. */
const precedence: readonly (readonly SimCloudWatchMathOperator[])[] = [
  ["||"],
  ["&&"],
  ["==", "!=", "<=", ">=", "<", ">"],
  ["+", "-"],
  ["*", "/"],
];

/**
 * Parse a metric math expression.
 */
export function parseSimCloudWatchMath(
  expression: string,
): SimCloudWatchMathNode {
  return new SimCloudWatchMathParser(expression).parse();
}

/**
 * A recursive descent parser over one expression.
 */
class SimCloudWatchMathParser {
  readonly #expression: string;
  readonly #tokens: readonly SimCloudWatchMathToken[];
  #position = 0;

  constructor(expression: string) {
    this.#expression = expression;
    this.#tokens = simCloudWatchMathTokens(expression);
  }

  parse(): SimCloudWatchMathNode {
    const node = this.#operation(0);

    this.#expectEnd();

    return node;
  }

  /** Everything joined by the operators of one level, left to right. */
  #operation(level: number): SimCloudWatchMathNode {
    const operators = precedence.at(level);

    if (operators === undefined) {
      return this.#negation();
    }

    let left = this.#operation(level + 1);
    let operator = this.#takeOneOf(operators);

    while (operator !== undefined) {
      const right = this.#operation(level + 1);

      left = { kind: "operation", operator, left, right };
      operator = this.#takeOneOf(operators);
    }

    return left;
  }

  #negation(): SimCloudWatchMathNode {
    return this.#take("-")
      ? { kind: "negation", of: this.#negation() }
      : this.#power();
  }

  /** A power, which groups from the right and takes a negative exponent. */
  #power(): SimCloudWatchMathNode {
    const left = this.#value();

    return this.#take("^")
      ? { kind: "operation", operator: "^", left, right: this.#negation() }
      : left;
  }

  #value(): SimCloudWatchMathNode {
    if (this.#take("(")) {
      const inner = this.#operation(0);

      this.#expect(")");

      return inner;
    }

    if (this.#take("[")) {
      return { kind: "list", items: this.#listUntil("]") };
    }

    return this.#named();
  }

  #named(): SimCloudWatchMathNode {
    const token = this.#tokens.at(this.#position);

    if (token === undefined || token.kind === "symbol") {
      throw this.#unexpected();
    }

    this.#position += 1;

    if (token.kind === "number") {
      return { kind: "number", value: Number(token.text) };
    }

    if (token.kind === "text") {
      return { kind: "text", value: token.text };
    }

    if (!this.#take("(")) {
      return { kind: "name", name: token.text };
    }

    refuseUnsimulatedSimCloudWatchFunction(token.text);

    const parameters = this.#listUntil(")");

    refuseExtraSimCloudWatchParameters(token.text, parameters.length);

    return { kind: "call", name: token.text, parameters };
  }

  #listUntil(close: string): readonly SimCloudWatchMathNode[] {
    const items: SimCloudWatchMathNode[] = [];

    if (this.#take(close)) {
      return items;
    }

    do {
      items.push(this.#operation(0));
    } while (this.#take(","));

    this.#expect(close);

    return items;
  }

  #takeOneOf(
    operators: readonly SimCloudWatchMathOperator[],
  ): SimCloudWatchMathOperator | undefined {
    return operators.find((operator) => this.#take(operator));
  }

  #take(symbol: string): boolean {
    const token = this.#tokens.at(this.#position);
    const found = token?.kind === "symbol" && token.text === symbol;

    this.#position += found ? 1 : 0;

    return found;
  }

  #expect(symbol: string): void {
    if (!this.#take(symbol)) {
      throw this.#unexpected();
    }
  }

  #expectEnd(): void {
    if (this.#position < this.#tokens.length) {
      throw this.#unexpected();
    }
  }

  #unexpected(): Error {
    const token = this.#tokens.at(this.#position);

    return simCloudWatchMathError(
      token === undefined
        ? `"${this.#expression}" ends too early.`
        : `"${token.text}" is out of place in "${this.#expression}".`,
    );
  }
}
