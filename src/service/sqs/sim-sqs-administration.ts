import type * as simSqsCommands from "./command/sim-sqs-command.types.js";
import type { SimSqsRequestOptions } from "./command/sim-sqs-request-options.js";
import type { SimSqsPermissionCommands } from "./command/queue/sim-sqs-permission-commands.js";
import type { SimSqsDeadLetterSourceCommands } from "./command/redrive/sim-sqs-dead-letter-source-commands.js";
import type { SimSqsMessageMoveCommands } from "./command/redrive/sim-sqs-message-move-commands.js";
import { SimSqsTagging } from "./sim-sqs-tagging.js";

/**
 * The commands that drain dead-letter queues and share queues with other
 * Accounts.
 *
 * `SimSqs` extends this for the reason it extends `SimSqsTagging`: the facade
 * grows by one method for every operation added.
 */
export abstract class SimSqsAdministration extends SimSqsTagging {
  protected abstract readonly deadLetterSourceCommands: SimSqsDeadLetterSourceCommands;
  protected abstract readonly messageMoveCommands: SimSqsMessageMoveCommands;
  protected abstract readonly permissionCommands: SimSqsPermissionCommands;

  /**
   * Handle a ListDeadLetterSourceQueues Command from the SDK.
   */
  async listDeadLetterSourceQueues(
    command: simSqsCommands.SimListDeadLetterSourceQueuesCommand,
    options?: SimSqsRequestOptions,
  ): Promise<simSqsCommands.SimListDeadLetterSourceQueuesCommandOutput> {
    await this.background.sequence();
    return this.deadLetterSourceCommands.list(command, options);
  }

  /**
   * Handle a StartMessageMoveTask Command from the SDK.
   */
  async startMessageMoveTask(
    command: simSqsCommands.SimStartMessageMoveTaskCommand,
    options?: SimSqsRequestOptions,
  ): Promise<simSqsCommands.SimStartMessageMoveTaskCommandOutput> {
    await this.background.sequence();
    return this.messageMoveCommands.start(command, options);
  }

  /**
   * Handle a CancelMessageMoveTask Command from the SDK.
   */
  async cancelMessageMoveTask(
    command: simSqsCommands.SimCancelMessageMoveTaskCommand,
    options?: SimSqsRequestOptions,
  ): Promise<simSqsCommands.SimCancelMessageMoveTaskCommandOutput> {
    await this.background.sequence();
    return this.messageMoveCommands.cancel(command, options);
  }

  /**
   * Handle a ListMessageMoveTasks Command from the SDK.
   */
  async listMessageMoveTasks(
    command: simSqsCommands.SimListMessageMoveTasksCommand,
    options?: SimSqsRequestOptions,
  ): Promise<simSqsCommands.SimListMessageMoveTasksCommandOutput> {
    await this.background.sequence();
    return this.messageMoveCommands.list(command, options);
  }

  /**
   * Handle an AddPermission Command from the SDK.
   */
  async addPermission(
    command: simSqsCommands.SimSqsAddPermissionCommand,
    options?: SimSqsRequestOptions,
  ): Promise<simSqsCommands.SimSqsAddPermissionCommandOutput> {
    await this.background.sequence();
    return this.permissionCommands.add(command, options);
  }

  /**
   * Handle a RemovePermission Command from the SDK.
   */
  async removePermission(
    command: simSqsCommands.SimSqsRemovePermissionCommand,
    options?: SimSqsRequestOptions,
  ): Promise<simSqsCommands.SimSqsRemovePermissionCommandOutput> {
    await this.background.sequence();
    return this.permissionCommands.remove(command, options);
  }
}
