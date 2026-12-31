import {
  SimWafResource,
  type SimWafResourceProperties,
} from "../resource/sim-waf-resource.js";
import type { SimWafUnsimulatedPart } from "../resource/sim-waf-unsimulated-part.js";
import {
  compiledSimWafExpressions,
  type SimWafCompiledExpressions,
  type SimWafRegularExpressionInput,
  simWafPatternStrings,
} from "./sim-waf-regular-expressions.js";

interface SimWafRegexPatternSetProperties extends SimWafResourceProperties {
  readonly regularExpressions: readonly SimWafRegularExpressionInput[];
}

/**
 * One named list of regular expressions a rule can point at.
 *
 * The patterns are compiled when the set is created, so an expression that
 * will not compile is refused where it was written rather than quietly
 * matching nothing when a request arrives.
 */
export class SimWafRegexPatternSet extends SimWafResource {
  #regularExpressions: readonly string[];
  #compiled: SimWafCompiledExpressions;

  constructor(properties: SimWafRegexPatternSetProperties) {
    super("regexpatternset", properties);

    this.#regularExpressions = simWafPatternStrings(
      properties.regularExpressions,
    );
    this.#compiled = compiledSimWafExpressions(this.#regularExpressions);
  }

  /**
   * The expressions this set holds, as they were written.
   */
  get regularExpressions(): readonly string[] {
    return this.#regularExpressions;
  }

  /**
   * The expressions this set holds, compiled.
   */
  get expressions(): readonly RegExp[] {
    return this.#compiled.expressions;
  }

  /**
   * The expressions this set holds and matches nothing with.
   */
  override get unsimulated(): readonly SimWafUnsimulatedPart[] {
    return [...this.#compiled.unsimulated, ...super.unsimulated];
  }

  /**
   * Write a new list of expressions over this one.
   *
   * Every expression is compiled before anything is replaced. A set that
   * refuses an update keeps the expressions it had.
   */
  replaceExpressions(properties: {
    readonly regularExpressions: readonly SimWafRegularExpressionInput[];
    readonly description?: string | undefined;
    readonly lockToken: string | undefined;
  }): void {
    const patterns = simWafPatternStrings(properties.regularExpressions);
    const compiled = compiledSimWafExpressions(patterns);

    this.takeLock(properties.lockToken);
    this.replaceDescription(properties.description);
    this.#regularExpressions = patterns;
    this.#compiled = compiled;
  }
}

export { type SimWafRegularExpressionInput } from "./sim-waf-regular-expressions.js";
