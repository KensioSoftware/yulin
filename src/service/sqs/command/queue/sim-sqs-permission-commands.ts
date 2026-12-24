import type { BackgroundScheduler } from "../../../../util/background/background.js";
import { SimSqsQueuePermissions } from "../../queue/sim-sqs-queue-permissions.js";
import type { SimSqsRequestOptions } from "../sim-sqs-request-options.js";
import type {
  SimSqsAddPermissionCommand,
  SimSqsAddPermissionCommandOutput,
  SimSqsRemovePermissionCommand,
  SimSqsRemovePermissionCommandOutput,
} from "./permission.command.js";
import {
  simSqsPermissionAccounts,
  simSqsPermissionActions,
  simSqsPermissionLabel,
} from "./sim-sqs-permission-input.js";
import type { SimSqsQueueAccess } from "./sim-sqs-queue-access.js";

interface SimSqsPermissionCommandsProperties {
  readonly access: SimSqsQueueAccess;
  readonly clock: BackgroundScheduler;
}

/**
 * The commands that add one statement to a queue policy and take one away.
 *
 * Each writes the queue's `Policy` attribute, so what they grant is evaluated
 * and reported the same way as a policy set through `SetQueueAttributes`.
 */
export class SimSqsPermissionCommands {
  private readonly access: SimSqsQueueAccess;
  private readonly clock: BackgroundScheduler;

  constructor(properties: SimSqsPermissionCommandsProperties) {
    this.access = properties.access;
    this.clock = properties.clock;
  }

  /**
   * Allow other Accounts some actions on a queue, under a label.
   */
  add(
    command: SimSqsAddPermissionCommand,
    options?: SimSqsRequestOptions,
  ): SimSqsAddPermissionCommandOutput {
    const { input } = command;
    const queue = this.access.requireByUrl(
      "sqs:AddPermission",
      input.QueueUrl,
      options,
    );
    const label = simSqsPermissionLabel(input.Label);
    const accountIds = simSqsPermissionAccounts(input.AWSAccountIds);
    const actions = simSqsPermissionActions(input.Actions);

    new SimSqsQueuePermissions(queue, this.clock.now()).add({
      label,
      accountIds,
      actions,
      resource: queue.arn.value,
    });

    return { $metadata: {} };
  }

  /**
   * Take away the permission a label names.
   */
  remove(
    command: SimSqsRemovePermissionCommand,
    options?: SimSqsRequestOptions,
  ): SimSqsRemovePermissionCommandOutput {
    const { input } = command;
    const queue = this.access.requireByUrl(
      "sqs:RemovePermission",
      input.QueueUrl,
      options,
    );

    new SimSqsQueuePermissions(queue, this.clock.now()).remove(
      simSqsPermissionLabel(input.Label),
    );

    return { $metadata: {} };
  }
}
