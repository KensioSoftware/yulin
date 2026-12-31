import type { SimWafRuleGroup } from "../../rule-group/sim-waf-rule-group.js";
import { simWafStatementsWithin } from "../../statement/sim-waf-nested-statements.js";
import type { SimWafLabelSummaryOutput } from "../managed-rule-group/managed-rule-group.command.js";
import type { SimWafRuleGroupOutput } from "./rule-group.command.js";

/**
 * What GetRuleGroup reports about one rule group.
 *
 * The rules are copies, and changing them leaves the group as it was. The
 * labels are the ones its rules add and the ones its label matches read.
 */
export function simWafRuleGroupOutput(
  ruleGroup: SimWafRuleGroup,
): SimWafRuleGroupOutput {
  const { configuration, labelNamespace } = ruleGroup;
  const rules = configuration.rules ?? [];

  return {
    Name: ruleGroup.name,
    Id: ruleGroup.id,
    ARN: ruleGroup.arn,
    Capacity: ruleGroup.capacity,
    LabelNamespace: labelNamespace,
    Description: ruleGroup.description,
    Rules: structuredClone(rules),
    VisibilityConfig: structuredClone(configuration.visibilityConfig),
    CustomResponseBodies: structuredClone(configuration.customResponseBodies),
    AvailableLabels: labelSummaries(
      rules.flatMap((rule) =>
        (rule.RuleLabels ?? []).map((label) => label.Name),
      ),
      labelNamespace,
    ),
    ConsumedLabels: labelSummaries(
      rules
        .flatMap((rule) => simWafStatementsWithin(rule.Statement))
        .map((statement) => statement.LabelMatchStatement?.Key),
      labelNamespace,
    ),
  };
}

function labelSummaries(
  names: readonly (string | undefined)[],
  labelNamespace: string,
): readonly SimWafLabelSummaryOutput[] {
  const qualified = names
    .filter((name) => name !== undefined)
    .map((name) =>
      name.startsWith("awswaf:") ? name : `${labelNamespace}${name}`,
    );

  return [...new Set(qualified)].map((name) => ({ Name: name }));
}
