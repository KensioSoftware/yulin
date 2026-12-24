import type { SimAwsResolvedCaller } from "../../../aws/caller/sim-aws-caller-resolver.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { parseSqsQueueArn } from "../../queue/sim-sqs-queue-arn.js";

/**
 * The actions a queue policy cannot share with another Account, even one
 * allowing `sqs:*`.
 */
const ownerOnlyActions: ReadonlySet<string> = new Set([
  "sqs:AddPermission",
  "sqs:CancelMessageMoveTask",
  "sqs:CreateQueue",
  "sqs:DeleteQueue",
  "sqs:ListMessageMoveTasks",
  "sqs:ListQueueTags",
  "sqs:RemovePermission",
  "sqs:SetQueueAttributes",
  "sqs:StartMessageMoveTask",
  "sqs:TagQueue",
  "sqs:UntagQueue",
]);

/**
 * Refuse another Account's caller an action only the queue's owner may take,
 * whatever the policies IAM evaluated allow.
 */
export function assertSimSqsOwnerAllowed(
  action: string,
  queueArn: string,
  { accountId, principal }: SimAwsResolvedCaller,
): void {
  if (
    accountId !== undefined &&
    ownerOnlyActions.has(action) &&
    accountId !== parseSqsQueueArn(queueArn)?.accountId
  ) {
    throw new SimIamAccessDenied({
      principal,
      reason: "only the Account owning the queue may do this",
      action,
      resource: queueArn,
    });
  }
}
