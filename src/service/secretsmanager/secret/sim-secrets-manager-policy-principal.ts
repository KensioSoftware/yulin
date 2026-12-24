import type { SimIamPolicyDocumentStatement } from "../../iam/policy/sim-iam-policy.js";

const principalTypes = new Set([
  "AWS",
  "CanonicalUser",
  "Federated",
  "Service",
]);

function isNames(value: unknown): boolean {
  const names: readonly unknown[] = Array.isArray(value) ? value : [value];

  return (
    names.length > 0 &&
    names.every((name) => typeof name === "string" && name !== "")
  );
}

function isPrincipal(value: unknown): boolean {
  if (typeof value !== "object" || value === null) {
    return value === "*";
  }

  const entries = Object.entries(value);

  return (
    entries.length > 0 &&
    entries.every(([type, names]) => principalTypes.has(type) && isNames(names))
  );
}

/**
 * Refuse a resource policy statement that does not say who it is about.
 *
 * An identity policy has no principal, and the shared policy document
 * validation leaves the element alone.
 */
export function requireSecretsManagerPolicyPrincipal(
  statement: SimIamPolicyDocumentStatement,
): void {
  const { Principal: principal, NotPrincipal: notPrincipal } = statement;

  if ((principal === undefined) === (notPrincipal === undefined)) {
    throw new Error("a statement must define either Principal or NotPrincipal");
  }

  if (!isPrincipal(principal ?? notPrincipal)) {
    throw new Error(
      `a principal is "*" or an object naming principals by type, such as AWS`,
    );
  }
}
