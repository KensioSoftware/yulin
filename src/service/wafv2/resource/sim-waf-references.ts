import { SimWafAssociatedItemException } from "../error/sim-wafv2.error.js";
import type { SimWafRuleGroup } from "../rule-group/sim-waf-rule-group.js";
import { simWafStatementsWithin } from "../statement/sim-waf-nested-statements.js";
import type { SimWafRuleInput } from "../web-acl/sim-waf-rule.type.js";
import type { SimWafWebAcl } from "../web-acl/sim-waf-web-acl.js";
import type { SimWafResourceStore } from "./sim-waf-resource-store.js";
import type { SimWafResource } from "./sim-waf-resource.js";

interface SimWafReferencesProperties {
  readonly webAcls: SimWafResourceStore<SimWafWebAcl>;
  readonly ruleGroups: SimWafResourceStore<SimWafRuleGroup>;
}

/**
 * Which web ACLs and rule groups have rules naming another WAFv2 resource.
 */
export class SimWafReferences {
  readonly #properties: SimWafReferencesProperties;

  constructor(properties: SimWafReferencesProperties) {
    this.#properties = properties;
  }

  /**
   * Refuse to delete a resource a rule still names.
   *
   * AWS refuses it too. The rule would be left reading a set or running a
   * group that nothing holds.
   */
  refuseReferenced(resource: SimWafResource): void {
    const { webAcls, ruleGroups } = this.#properties;
    const users = [
      ...webAcls.all(resource.scope),
      ...ruleGroups.all(resource.scope),
    ]
      .filter((user) =>
        simWafReferencedArns(user.configuration.rules).includes(resource.arn),
      )
      .map((user) => user.arn);

    if (users.length > 0) {
      throw new SimWafAssociatedItemException(
        `AWS WAF couldn't perform the operation because your resource is ` +
          `being used by another resource or it's associated with another ` +
          `resource: ${resource.arn} is used by ${users.join(", ")}.`,
      );
    }
  }
}

/**
 * What an update holds when a rule names a resource that is not here, which is
 * what the rules it replaces already named. A resource still named cannot be
 * deleted, so one that is missing was held before.
 *
 * Reading a web ACL a stack deployed and writing it back keeps its held rules,
 * and an update naming anything new that is missing is refused.
 */
export function simWafHoldsAsBefore(
  previous: readonly SimWafRuleInput[] | undefined,
): (arn: string) => boolean {
  const named = new Set(simWafReferencedArns(previous));

  return (arn) => named.has(arn);
}

function simWafReferencedArns(
  rules: readonly SimWafRuleInput[] | undefined,
): readonly (string | undefined)[] {
  return (rules ?? [])
    .flatMap((rule) => simWafStatementsWithin(rule.Statement))
    .flatMap((statement) => [
      statement.IPSetReferenceStatement?.ARN,
      statement.RegexPatternSetReferenceStatement?.ARN,
      statement.RuleGroupReferenceStatement?.ARN,
    ]);
}
