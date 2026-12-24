import type {
  SimIamPolicyDocument,
  SimIamPolicyDocumentPrincipal,
} from "../../iam/policy/sim-iam-policy.js";
import { SimSqsOverLimit } from "../error/sim-sqs-limit.error.js";

const maximumStatements = 20;
const maximumPrincipals = 50;

/**
 * Refuse a queue policy with more statements or principals than SQS allows.
 */
export function assertSimSqsQueuePolicyQuotas(
  document: SimIamPolicyDocument,
): void {
  const statements = [document.Statement ?? []].flat();
  const principals = statements.flatMap((statement) =>
    named(statement.Principal ?? statement.NotPrincipal),
  );

  assertWithin("statements", statements.length, maximumStatements);
  assertWithin("principals", principals.length, maximumPrincipals);
}

function named(
  principal: SimIamPolicyDocumentPrincipal | undefined,
): readonly string[] {
  if (principal === undefined) {
    return [];
  }

  if (typeof principal === "string") {
    return [principal];
  }

  return Object.values(principal).flat();
}

function assertWithin(name: string, count: number, maximum: number): void {
  if (count > maximum) {
    throw new SimSqsOverLimit(
      `${String(count)} ${name} were found in the queue policy, maximum ` +
        `allowed is ${String(maximum)}.`,
    );
  }
}
