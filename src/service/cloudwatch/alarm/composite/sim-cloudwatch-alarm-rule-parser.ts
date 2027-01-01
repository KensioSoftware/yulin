import {
  simCloudWatchAlarmStates,
  type SimCloudWatchAlarmState,
} from "../sim-cloudwatch-alarm-state.js";
import type {
  SimCloudWatchAlarmRule,
  SimCloudWatchRuleCondition,
} from "./sim-cloudwatch-alarm-rule.js";
import {
  simCloudWatchRuleError,
  type SimCloudWatchRuleToken,
  simCloudWatchRuleTokens,
} from "./sim-cloudwatch-alarm-rule-tokens.js";

const thresholdPattern = /^(\d+)(%?)$/;
const constantPattern = /^(true|false)$/i;

/**
 * Parse a composite alarm's rule.
 *
 * `nameOf` turns a reference, which is an alarm name or an alarm ARN, into the
 * name of an alarm in the composite alarm's own account and region.
 *
 * https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarm-combining.html
 */
export function parseSimCloudWatchAlarmRule(
  text: string,
  nameOf: (reference: string) => string,
): SimCloudWatchAlarmRule {
  return new SimCloudWatchAlarmRuleParser(text, nameOf).parse();
}

class SimCloudWatchAlarmRuleParser {
  readonly #text: string;
  readonly #nameOf: (reference: string) => string;
  readonly #tokens: readonly SimCloudWatchRuleToken[];
  readonly #children = new Set<string>();
  #position = 0;

  constructor(text: string, nameOf: (reference: string) => string) {
    this.#text = text;
    this.#nameOf = nameOf;
    this.#tokens = simCloudWatchRuleTokens(text);
  }

  parse(): SimCloudWatchAlarmRule {
    const holds = this.#either();

    this.#expectEnd();

    return { text: this.#text, children: [...this.#children], holds };
  }

  #either(): SimCloudWatchRuleCondition {
    const conditions = [this.#both()];

    while (this.#take("OR")) {
      conditions.push(this.#both());
    }

    return (stateOf) => conditions.some((condition) => condition(stateOf));
  }

  #both(): SimCloudWatchRuleCondition {
    const conditions = [this.#negatable()];

    while (this.#take("AND")) {
      conditions.push(this.#negatable());
    }

    return (stateOf) => conditions.every((condition) => condition(stateOf));
  }

  #negatable(): SimCloudWatchRuleCondition {
    if (this.#take("NOT")) {
      const condition = this.#negatable();

      return (stateOf) => !condition(stateOf);
    }

    if (this.#take("(")) {
      const condition = this.#either();

      this.#expect(")");

      return condition;
    }

    return this.#condition();
  }

  #condition(): SimCloudWatchRuleCondition {
    if (this.#take("AT_LEAST")) {
      return this.#atLeast();
    }

    const token = this.#tokens.at(this.#position);

    if (token?.quoted === false && constantPattern.test(token.text)) {
      this.#position += 1;

      const constant = token.text.toLowerCase() === "true";

      return () => constant;
    }

    const state = this.#state();

    this.#expect("(");

    const child = this.#reference();

    this.#expect(")");

    return (stateOf) => stateOf(child) === state;
  }

  /** AT_LEAST(2, ALARM, (a, b, c)), or a percentage of them. */
  #atLeast(): SimCloudWatchRuleCondition {
    this.#expect("(");

    const [, amount, percent] = thresholdPattern.exec(this.#next().text) ?? [];

    if (amount === undefined) {
      throw simCloudWatchRuleError(
        "AT_LEAST takes a number or a percentage of alarms first.",
      );
    }

    this.#expect(",");

    const negated = this.#take("NOT");
    const state = this.#state();

    this.#expect(",");

    const children = this.#references();

    this.#expect(")");

    const wanted =
      percent === "%"
        ? (Number(amount) * children.length) / 100
        : Number(amount);

    return (stateOf) =>
      children.filter((child) => (stateOf(child) === state) !== negated)
        .length >= wanted;
  }

  #references(): readonly string[] {
    this.#expect("(");

    const references = [this.#reference()];

    while (this.#take(",")) {
      references.push(this.#reference());
    }

    this.#expect(")");

    return references;
  }

  #reference(): string {
    const name = this.#nameOf(this.#next().text);

    this.#children.add(name);

    return name;
  }

  #state(): SimCloudWatchAlarmState {
    const state = simCloudWatchAlarmStates.find((one) => this.#take(one));

    if (state === undefined) {
      throw this.#unexpected();
    }

    return state;
  }

  #take(keyword: string): boolean {
    const token = this.#tokens.at(this.#position);
    const found = token?.quoted === false && token.text === keyword;

    this.#position += found ? 1 : 0;

    return found;
  }

  #expect(keyword: string): void {
    if (!this.#take(keyword)) {
      throw this.#unexpected();
    }
  }

  #expectEnd(): void {
    if (this.#position < this.#tokens.length) {
      throw this.#unexpected();
    }
  }

  #next(): SimCloudWatchRuleToken {
    const token = this.#tokens.at(this.#position);

    // oxlint-disable-next-line security/detect-possible-timing-attacks
    if (token === undefined) {
      throw this.#unexpected();
    }

    this.#position += 1;

    return token;
  }

  #unexpected(): Error {
    const token = this.#tokens.at(this.#position);

    return simCloudWatchRuleError(
      `${token?.text ?? "Its end"} is out of place in ${this.#text}.`,
    );
  }
}
