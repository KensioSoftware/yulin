import { SimSqsOverLimit } from "../../error/sim-sqs-limit.error.js";
import {
  SimSqsInvalidParameterValue,
  SimSqsMissingParameter,
} from "../../error/sim-sqs.error.js";

const maximumActions = 7;
const labelPattern = /^[\w-]{1,80}$/;
const accountIdPattern = /^\d{12}$/;

/**
 * The operations a queue policy can share with another Account. The rest are
 * the queue owner's alone.
 */
const shareableActions: ReadonlySet<string> = new Set([
  "*",
  "ChangeMessageVisibility",
  "DeleteMessage",
  "GetQueueAttributes",
  "GetQueueUrl",
  "ListDeadLetterSourceQueues",
  "PurgeQueue",
  "ReceiveMessage",
  "SendMessage",
]);

function invalid(name: string, value: string, reason: string): Error {
  return new SimSqsInvalidParameterValue(
    `Value ${value} for parameter ${name} is invalid. Reason: ${reason}.`,
  );
}

function required(
  name: string,
  values: readonly string[] | undefined,
): readonly string[] {
  if (values === undefined || values.length === 0) {
    throw new SimSqsMissingParameter(
      `The request must contain the parameter ${name}.`,
    );
  }

  return values;
}

/**
 * The label a permission is added and removed by.
 */
export function simSqsPermissionLabel(label: string | undefined): string {
  if (label === undefined || label === "") {
    throw new SimSqsMissingParameter(
      "The request must contain the parameter Label.",
    );
  }

  if (!labelPattern.test(label)) {
    throw invalid(
      "Label",
      label,
      "Can only include alphanumeric characters, hyphens, or underscores. 1 " +
        "to 80 in length",
    );
  }

  return label;
}

/**
 * The Accounts a permission is granted to.
 */
export function simSqsPermissionAccounts(
  accountIds: readonly string[] | undefined,
): readonly string[] {
  const ids = required("AWSAccountIds", accountIds);

  for (const id of ids) {
    if (!accountIdPattern.test(id)) {
      throw invalid("PrincipalId", id, "Unable to verify");
    }
  }

  return ids;
}

/**
 * The IAM actions a permission grants, in the form SQS writes them into the
 * queue policy.
 */
export function simSqsPermissionActions(
  requested: readonly string[] | undefined,
): readonly string[] {
  const actions = required("Actions", requested);

  if (actions.length > maximumActions) {
    throw new SimSqsOverLimit(
      `${String(actions.length)} Actions were found, maximum allowed is ` +
        `${String(maximumActions)}.`,
    );
  }

  for (const action of actions) {
    if (!shareableActions.has(action)) {
      throw invalid(
        "ActionName",
        `SQS:${action}`,
        "Only the queue owner is allowed to invoke this action",
      );
    }
  }

  return actions.map((action) => `SQS:${action}`);
}
