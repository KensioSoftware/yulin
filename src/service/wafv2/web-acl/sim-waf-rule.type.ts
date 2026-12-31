import type { SimClock } from "../../../util/clock/sim-clock.js";
import type { SimWafOverrideActionInput } from "../managed/sim-waf-managed-group.type.js";
import type { SimWafManagedRules } from "../managed/sim-waf-managed-rules.js";
import type { SimWafRegexPatternSet } from "../regex-pattern-set/sim-waf-regex-pattern-set.js";
import type { SimWafClientOrigins } from "../address/sim-waf-client-origins.js";
import type { SimWafIpSet } from "../ip-set/sim-waf-ip-set.js";
import type { SimWafRuleGroup } from "../rule-group/sim-waf-rule-group.js";
import type { SimWafScope } from "../scope/sim-waf-scope.js";
import type { SimWafResourceStore } from "../resource/sim-waf-resource-store.js";
import type { SimWafInspectedRequest } from "../evaluate/sim-waf-inspected-request.js";
import type { SimWafStatementInput } from "../statement/sim-waf-statement.type.js";
import type { SimWafAction } from "./sim-waf-action.js";
import type { SimWafActionInput } from "./sim-waf-action.type.js";
import type { SimWafCustomResponseBodies } from "./sim-waf-custom-response.type.js";
import type { SimWafRule } from "./sim-waf-rule.js";
import type { SimWafLabelInput } from "./sim-waf-rule-labels.js";

/**
 * Minimal structural WAFv2 Rule.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/wafv2/Interface/Rule/
 */
export interface SimWafRuleInput {
  readonly Name?: string | undefined;
  readonly Priority?: number | undefined;
  readonly Statement?: SimWafStatementInput | undefined;
  readonly Action?: SimWafActionInput | undefined;
  readonly OverrideAction?: SimWafOverrideActionInput | undefined;
  readonly RuleLabels?: readonly SimWafLabelInput[] | undefined;
  readonly CaptchaConfig?: unknown;
  readonly ChallengeConfig?: unknown;
  readonly VisibilityConfig?: unknown;
}

/**
 * What a web ACL brings to compiling its rules, which is everything a rule is
 * compiled against bar the custom responses it was written with.
 */
export interface SimWafWebAclRuleScope {
  readonly regexPatternSets: SimWafResourceStore<SimWafRegexPatternSet>;
  readonly ipSets: SimWafResourceStore<SimWafIpSet>;
  readonly ruleGroups: SimWafResourceStore<SimWafRuleGroup>;
  readonly clientOrigins: SimWafClientOrigins;
  readonly managedRules: SimWafManagedRules;

  /**
   * The simulation's sense of time. A rate-based rule counts against it, so
   * advancing the clock past a rule's evaluation window drops what it counted.
   */
  readonly clock: SimClock;
}

/**
 * What a rule is compiled against.
 */
export interface SimWafRuleScope extends SimWafWebAclRuleScope {
  /** The scope of the web ACL or rule group the rules are in. */
  readonly scope: SimWafScope;

  /**
   * Whether a rule naming a resource that is not here is held. It is refused
   * otherwise.
   */
  readonly holdsMissingReference: (arn: string) => boolean;

  readonly customResponseBodies: SimWafCustomResponseBodies;

  /** The prefix the labels these rules add are qualified by. */
  readonly labelNamespace: string;
}

/**
 * One compiled rule, before its name, priority and labels are put to it.
 */
export interface SimWafCompiledRule {
  readonly evaluate: SimWafRuleEvaluator;

  /** The addresses a rate-based rule is limiting now. */
  readonly limitedAddresses?: (() => readonly string[]) | undefined;

  /** The rules of the group a rule group reference names. */
  readonly groupRules?: (() => readonly SimWafRule[]) | undefined;
}

/**
 * What one compiled rule does with a request.
 *
 * A rule that claims the request answers with the action to apply, and one
 * that does not answers with nothing. The action is not the rule's own for
 * every rule: a rule naming a rule group answers with the action of
 * whichever rule inside the group claimed the request.
 */
export type SimWafRuleEvaluator = (
  request: SimWafInspectedRequest,
) => SimWafAction | undefined;
