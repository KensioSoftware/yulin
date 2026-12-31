import {
  SimWafMissingReferenceException,
  SimWafUnsimulatedInputException,
} from "../error/sim-wafv2.error.js";
import type { SimWafInspectedRequest } from "../evaluate/sim-waf-inspected-request.js";
import type { SimWafAction } from "./sim-waf-action.js";
import {
  refuseUnsimulatedSimWafRuleInput,
  requiredSimWafRuleName,
  requiredSimWafRulePriority,
} from "./sim-waf-rule-input.js";
import { simWafRuleLabels } from "./sim-waf-rule-labels.js";
import { compileSimWafRuleEvaluator } from "./sim-waf-rule-evaluator.js";
import type {
  SimWafCompiledRule,
  SimWafRuleInput,
  SimWafRuleScope,
} from "./sim-waf-rule.type.js";

interface SimWafRuleProperties {
  readonly name: string;
  readonly priority: number;
  readonly labels: readonly string[];
  readonly compiled: SimWafCompiledRule;
  readonly unsimulatedReason?: string | undefined;
}

/**
 * What a rule held without being evaluated does with every request.
 */
function claimsNothing(): undefined {
  // A held rule claims no request, so every request goes on to the next rule.
}

/**
 * Whether a rule is held for the reason it could not be compiled.
 */
function isHeldFor(error: unknown, scope: SimWafRuleScope): error is Error {
  return (
    error instanceof SimWafUnsimulatedInputException ||
    (error instanceof SimWafMissingReferenceException &&
      scope.holdsMissingReference(error.referencedArn))
  );
}

/**
 * One rule of a web ACL, compiled so a request can be evaluated against it.
 *
 * The statement is turned into an evaluator when the web ACL is written. A
 * rule using something Yulin does not simulate is held all the same, as a
 * rule that claims no request, and says why in `unsimulatedReason`. The web
 * ACL reports it from there.
 */
export class SimWafRule {
  public readonly name: string;
  public readonly priority: number;

  /**
   * Why this rule claims no request, when it uses something Yulin does not
   * simulate.
   *
   * AWS would evaluate it. A request it would have claimed goes on to the
   * next rule here.
   */
  public readonly unsimulatedReason: string | undefined;

  readonly #labels: readonly string[];
  readonly #compiled: SimWafCompiledRule;

  private constructor(properties: SimWafRuleProperties) {
    this.name = properties.name;
    this.priority = properties.priority;
    this.#labels = properties.labels;
    this.#compiled = properties.compiled;
    this.unsimulatedReason = properties.unsimulatedReason;
  }

  /**
   * Compile one rule as it was written.
   *
   * Input WAFv2 itself would refuse is refused here too. A rule using
   * something only Yulin leaves out compiles to one that claims nothing.
   */
  static compile(input: SimWafRuleInput, scope: SimWafRuleScope): SimWafRule {
    const name = requiredSimWafRuleName(input.Name);
    const priority = requiredSimWafRulePriority(input.Priority, name);
    const labels = simWafRuleLabels(
      input.RuleLabels,
      name,
      scope.labelNamespace,
    );

    try {
      refuseUnsimulatedSimWafRuleInput(input, name);

      return new SimWafRule({
        name,
        priority,
        labels,
        compiled: compileSimWafRuleEvaluator(input, name, scope),
      });
    } catch (error) {
      if (!isHeldFor(error, scope)) {
        throw error;
      }

      return new SimWafRule({
        name,
        priority,
        labels,
        compiled: { evaluate: claimsNothing },
        unsimulatedReason: error.message,
      });
    }
  }

  /**
   * What this rule does with a request, which is nothing when it does not
   * claim it.
   *
   * A rule labels the requests it claims whatever action it goes on to take,
   * counted ones included, because a label is how a rule that runs later finds
   * out this one matched.
   *
   * `override` is the action a web ACL set this rule to in the rule group
   * holding it. It replaces the rule's own.
   */
  evaluate(
    request: SimWafInspectedRequest,
    override?: SimWafAction,
  ): SimWafAction | undefined {
    const action = this.#compiled.evaluate(request);

    if (action === undefined) {
      return undefined;
    }

    for (const label of this.#labels) {
      request.labels.add(label);
    }

    return (override ?? action).resolvedFor(request);
  }

  /**
   * The client addresses this rule is limiting now, or nothing when it is no
   * rate limit on an address.
   */
  limitedAddresses(): readonly string[] | undefined {
    return this.#compiled.limitedAddresses?.();
  }

  /**
   * The rules of the group this rule names, as this web ACL runs them. A rule
   * naming no rule group has none.
   */
  groupRules(): readonly SimWafRule[] {
    return this.#compiled.groupRules?.() ?? [];
  }
}
