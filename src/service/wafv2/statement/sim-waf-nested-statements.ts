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
