import { invalidSimWafRule } from "../statement/sim-waf-rule-refusals.js";

/**
 * Minimal structural WAFv2 Label, which a rule adds to a request it matches.
 */
export interface SimWafLabelInput {
  readonly Name?: string | undefined;
}

/** The strings AWS keeps for its own labels. */
const reservedNames = new Set([
  "awswaf",
  "aws",
  "waf",
  "rulegroup",
  "webacl",
  "regexpatternset",
  "ipset",
  "managed",
]);

/** A label is at most five namespaces and a name. */
const mostComponents = 6;

/**
 * Read the labels a rule adds to the requests it claims, by their fully
 * qualified names.
 *
 * A rule is written with the short name. AWS puts the prefix of the web ACL or
 * rule group in front of it as the label is added. The prefix is what keeps
 * two rule groups using one name apart.
 */
export function simWafRuleLabels(
  labels: readonly SimWafLabelInput[] | undefined,
  ruleName: string,
  labelNamespace: string,
): readonly string[] {
  return (labels ?? []).map(({ Name: name }) => {
    if (name === undefined || name === "") {
      invalidSimWafRule(ruleName, "A rule label needs a Name");
    }

    const components = name.split(":");
    const reserved = components.find((part) => reservedNames.has(part));

    if (reserved !== undefined || components.length > mostComponents) {
      invalidSimWafRule(
        ruleName,
        `The label ${name} has at most five namespaces before its name, and ` +
          `none of ${[...reservedNames].join(", ")} among them`,
      );
    }

    return `${labelNamespace}${name}`;
  });
}
