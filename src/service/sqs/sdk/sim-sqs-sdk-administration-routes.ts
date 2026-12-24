import {
  simSdkCallerOptions,
  type SimSdkCommandRoute,
} from "../../../sdk/index.js";
import type {
  SimSqsAddPermissionCommand,
  SimSqsRemovePermissionCommand,
} from "../command/queue/permission.command.js";
import type {
  SimCancelMessageMoveTaskCommand,
  SimListDeadLetterSourceQueuesCommand,
  SimListMessageMoveTasksCommand,
  SimStartMessageMoveTaskCommand,
} from "../command/redrive/redrive.command.js";
import type { SimSqs } from "../sim-sqs.js";

/**
 * The SDK Command routes for draining dead-letter queues and sharing queues
 * with other Accounts.
 */
export function simSqsAdministrationRoutes(
  simSqs: SimSqs,
): readonly (readonly [string, SimSdkCommandRoute])[] {
  return [
    [
      "ListDeadLetterSourceQueuesCommand",
      async (command, context): Promise<unknown> =>
        await simSqs.listDeadLetterSourceQueues(
          command as SimListDeadLetterSourceQueuesCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "StartMessageMoveTaskCommand",
      async (command, context): Promise<unknown> =>
        await simSqs.startMessageMoveTask(
          command as SimStartMessageMoveTaskCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "CancelMessageMoveTaskCommand",
      async (command, context): Promise<unknown> =>
        await simSqs.cancelMessageMoveTask(
          command as SimCancelMessageMoveTaskCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "ListMessageMoveTasksCommand",
      async (command, context): Promise<unknown> =>
        await simSqs.listMessageMoveTasks(
          command as SimListMessageMoveTasksCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "AddPermissionCommand",
      async (command, context): Promise<unknown> =>
        await simSqs.addPermission(
          command as SimSqsAddPermissionCommand,
          simSdkCallerOptions(context),
        ),
    ],
    [
      "RemovePermissionCommand",
      async (command, context): Promise<unknown> =>
        await simSqs.removePermission(
          command as SimSqsRemovePermissionCommand,
          simSdkCallerOptions(context),
        ),
    ],
  ];
}
