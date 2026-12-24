import { jsonStringify } from "../../../util/type-guard/json.js";
import type { SimIamPolicyDocument } from "../../iam/policy/sim-iam-policy.js";
import {
  SimIamLabelledPermissions,
  type SimIamPermissionGrant,
} from "../../iam/policy/sim-iam-policy-permission.js";
import { SimSqsInvalidParameterValue } from "../error/sim-sqs.error.js";
import type { SimSqsQueue } from "./sim-sqs-queue.js";
import { simSqsQueuePolicyAttributeName } from "./sim-sqs-queue-attribute-specs.js";

/**
 * The policy of one queue, as the labelled permissions `AddPermission` and
 * `RemovePermission` work on.
 */
export class SimSqsQueuePermissions {
  private readonly queue: SimSqsQueue;
  private readonly changedAt: Date;
  private readonly held: SimIamLabelledPermissions;

  constructor(queue: SimSqsQueue, changedAt: Date) {
    this.queue = queue;
    this.changedAt = changedAt;
    this.held = new SimIamLabelledPermissions(
      queue.attributes.queuePolicy?.document,
      `${queue.arn.value}/SQSDefaultPolicy`,
    );
  }

  /**
   * Add a permission, whose label no other statement may carry.
   */
  add(grant: SimIamPermissionGrant): void {
    if (this.held.has(grant.label)) {
      throw invalidLabel(grant.label, "Already exists");
    }

    this.write(this.held.with(grant));
  }

  /**
   * Take away the permission a label names.
   */
  remove(label: string): void {
    if (!this.held.has(label)) {
      throw invalidLabel(label, "can't find label on existing policy");
    }

    this.write(this.held.without(label));
  }

  private write(policy: SimIamPolicyDocument | undefined): void {
    this.queue.applyAttributes(
      {
        [simSqsQueuePolicyAttributeName]:
          policy === undefined ? "" : jsonStringify(policy),
      },
      this.changedAt,
    );
  }
}

function invalidLabel(label: string, reason: string): Error {
  return new SimSqsInvalidParameterValue(
    `Value ${label} for parameter Label is invalid. Reason: ${reason}.`,
  );
}
