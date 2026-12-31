import type { SimWafMatcher } from "./sim-waf-field-match.js";
import { simWafNamespacePrefix } from "../evaluate/sim-waf-request-labels.js";
import { invalidSimWafRule } from "./sim-waf-rule-refusals.js";

/**
 * Minimal structural WAFv2 LabelMatchStatement.
 */
export interface SimWafLabelMatchStatementInput {
  readonly Scope?: string | undefined;
  readonly Key?: string | undefined;
}

/** What the fully qualified name of every label starts with. */
const qualifiedPrefix = "awswaf:";

/**
 * Build the matcher for a statement that reads the labels a request picked up.
 *
 * The labels come from the rules that already ran, so a label match reads what
 * the rules at lower priorities left behind. That is the whole of the pattern
 * teams tune a managed rule group with: run the group in count mode, and block
 * on the label of the one rule in it that matters.
 *
 * A key starting with `awswaf:` is matched from the start of the label. Any
 * other key is matched against the labels of the rule's own web ACL or rule
 * group, which `labelNamespace` is the prefix of. A label another rule group
 * added needs the qualified form.
 */
export function compileSimWafLabelMatch(
  statement: SimWafLabelMatchStatementInput,
  ruleName: string,
  labelNamespace: string,
): SimWafMatcher {
  const { Key: key, Scope: scope } = statement;

  if (key === undefined || key === "") {
    invalidSimWafRule(ruleName, "A LabelMatchStatement needs a Key to match");
  }

  if (scope === "LABEL") {
    return key.startsWith(qualifiedPrefix)
      ? (request): boolean => request.labels.has(key)
      : ownLabelMatcher(labelNamespace, (label) =>
          `:${label}`.endsWith(`:${key}`),
        );
  }

  if (scope === "NAMESPACE") {
    return key.startsWith(qualifiedPrefix)
      ? (request): boolean => request.labels.hasNamespace(key)
      : ownLabelMatcher(labelNamespace, (label) =>
          `:${label.slice(0, label.lastIndexOf(":") + 1)}`.includes(
            `:${simWafNamespacePrefix(key)}`,
          ),
        );
  }

  invalidSimWafRule(
    ruleName,
    `The label match scope ${String(scope)} is LABEL or NAMESPACE`,
  );
}

/**
 * Match on the labels one web ACL or rule group added, with its prefix taken
 * off them.
 */
function ownLabelMatcher(
  labelNamespace: string,
  test: (label: string) => boolean,
): SimWafMatcher {
  return (request): boolean =>
    request.labels
      .within(labelNamespace)
      .some((label) => test(label.slice(labelNamespace.length)));
}
