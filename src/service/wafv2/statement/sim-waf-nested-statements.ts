import type { SimWafStatementInput } from "./sim-waf-statement.type.js";

/**
 * A statement and every statement written inside it.
 *
 * Statements nest in logical statements, and as the scope-down statement of a
 * rate limit or a managed rule group.
 */
export function simWafStatementsWithin(
  statement: SimWafStatementInput | undefined,
): readonly SimWafStatementInput[] {
  if (statement === undefined) {
    return [];
  }

  const nested = [
    ...(statement.AndStatement?.Statements ?? []),
    ...(statement.OrStatement?.Statements ?? []),
    statement.NotStatement?.Statement,
    statement.RateBasedStatement?.ScopeDownStatement,
    statement.ManagedRuleGroupStatement?.ScopeDownStatement,
  ];

  return [
    statement,
    ...nested.flatMap((inner) => simWafStatementsWithin(inner)),
  ];
}

/**
 * The headers a rule reads a forwarded client address from.
 *
 * AWS WAF does not apply a rule to a request missing one of them. No action is
 * taken and no fallback behaviour applies, whatever the rest of the statement
 * would have decided.
 */
export function simWafForwardedHeaderNames(
  statement: SimWafStatementInput | undefined,
): readonly string[] {
  return simWafStatementsWithin(statement)
    .flatMap((within) => [
      within.IPSetReferenceStatement?.IPSetForwardedIPConfig,
      within.GeoMatchStatement?.ForwardedIPConfig,
      within.AsnMatchStatement?.ForwardedIPConfig,
      within.RateBasedStatement?.ForwardedIPConfig,
    ])
    .flatMap((config) => config?.HeaderName ?? []);
}
