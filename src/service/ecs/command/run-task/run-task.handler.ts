import type { CommandHandler } from "../../../../command/command-handler.js";
import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import type { SimEcsCluster } from "../../cluster/sim-ecs-cluster.js";
import { simEcsLaunchSettingNames } from "../../launch/sim-ecs-launch-settings.js";
import {
  simEcsManagedTags,
  simEcsTaskTags,
} from "../../tag/sim-ecs-propagated-tags.js";
import { SimEcsTaskRunner } from "../../task/run/sim-ecs-task-runner.js";
import type { SimEcsTaskArn } from "../../task/sim-ecs-task-arn.js";
import type { SimEcsTaskDetail } from "../../task/sim-ecs-task-detail.js";
import { SimEcsTaskFactory } from "../../task/sim-ecs-task-factory.js";
import type { SimEcsTaskStore } from "../../task/sim-ecs-task-store.js";
import type { SimEcsTask } from "../../task/sim-ecs-task.js";
import { requiredRunnableTaskDefinition } from "../../task-definition/sim-ecs-runnable-task-definition.js";
import type { SimEcsTaskDefinitionStore } from "../../task-definition/sim-ecs-task-definition-store.js";
import type { SimEcsTaskDefinition } from "../../task-definition/sim-ecs-task-definition.js";
import { simEcsClusterCondition } from "../authorize/sim-ecs-authorizer.js";
import { simEcsAuthorizeTaggedCreate } from "../authorize/sim-ecs-tag-on-create.js";
import type { SimEcsRunTaskCommandContext } from "../sim-ecs-command-context.js";
import { SimEcsCommandHandler } from "../sim-ecs-command-handler.js";
import type { SimEcsRequestOptions } from "../sim-ecs-request-options.js";
import { SimEcsRequestedCluster } from "../sim-ecs-requested-cluster.js";
import { SimEcsRunTaskRequest } from "./run-task-request.js";
import { SimEcsRunTaskTokens } from "./run-task-tokens.js";
import type {
  SimRunTaskCommand,
  SimRunTaskCommandInput,
  SimRunTaskCommandOutput,
} from "./run-task.command.js";

const acceptedInput: readonly string[] = [
  "cluster",
  "taskDefinition",
  "count",
  "group",
  "overrides",
  "startedBy",
  "clientToken",
  "placementConstraints",
  "placementStrategy",
  "tags",
  "propagateTags",
  "enableECSManagedTags",
  ...simEcsLaunchSettingNames,
];

/**
 * What one task of a `RunTask` request is started from.
 */
interface SimEcsStartingTask {
  readonly cluster: SimEcsCluster;
  readonly taskDefinition: SimEcsTaskDefinition;
  readonly request: SimEcsRunTaskRequest;
}

/**
 * Simulated ECS RunTaskCommand handler.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ecs/command/RunTaskCommand/
 */
export class RunTaskCommandHandler
  extends SimEcsCommandHandler
  implements CommandHandler<SimRunTaskCommand, SimRunTaskCommandOutput>
{
  private readonly taskDefinitions: SimEcsTaskDefinitionStore;
  private readonly tasks: SimEcsTaskStore;
  private readonly accountRegionScope: SimAwsAccountRegionScope;
  private readonly requestedCluster: SimEcsRequestedCluster;
  private readonly taskFactory: SimEcsTaskFactory;
  private readonly runner: SimEcsTaskRunner;
  private readonly taskArn: SimEcsTaskArn;
  private readonly tokens = new SimEcsRunTaskTokens();

  constructor(context: SimEcsRunTaskCommandContext) {
    super(context, "RunTask", acceptedInput);
    this.taskDefinitions = context.taskDefinitions;
    this.tasks = context.tasks;
    this.accountRegionScope = context.accountRegionScope;
    this.requestedCluster = new SimEcsRequestedCluster(context);
    this.taskArn = context.taskArn;
    this.taskFactory = new SimEcsTaskFactory(context.taskArn);
    this.runner = new SimEcsTaskRunner({
      bindings: context.bindings,
      background: context.background,
      runAsOwner: context.runAsOwner,
      regionName: context.accountRegionScope.regionName,
      secretStores: context.secretStores,
    });
  }

  /**
   * Start a task in a cluster, and answer before its containers run.
   *
   * The task is returned in the state real ECS returns one in, which is a task
   * that has not started yet. Its containers run on the simulator's background
   * work, so a test reads what they did once that work is complete.
   *
   * The task definition is resolved before the caller is authorized, because
   * `RunTask` authorizes against the revision it would run and a family named
   * on its own does not say which revision that is. A repeated request is
   * authorized against the revision it ran the first time, which may have been
   * deregistered since.
   *
   * A placement constraint or strategy is taken and changes nothing, since
   * every simulated task runs in this process.
   */
  async handle(
    command: SimRunTaskCommand,
    options?: SimEcsRequestOptions,
  ): Promise<SimRunTaskCommandOutput> {
    this.refuseUnaccepted(command.input);

    const request = new SimEcsRunTaskRequest(
      command.input,
      this.accountRegionScope,
    );

    await this.sequence();

    const cluster = this.requestedCluster.active(command.input.cluster);
    const taskDefinition =
      this.tokens
        .find(cluster.clusterName, command.input, this.background.now())
        ?.revisionFor(command.input) ??
      requiredRunnableTaskDefinition(
        this.taskDefinitions.resolve(request.taskDefinitionId),
      );
    request.overrides.refuseUnknownContainers(taskDefinition.containers);
    request.launch.refuseUnfit(taskDefinition);

    const starting = { cluster, taskDefinition, request };

    this.authorize(starting, command.input, options);

    return {
      $metadata: {},
      tasks: this.startOrRepeat(starting, command.input),
      failures: [],
    };
  }

  /**
   * Ensure the caller may run the task, as the Roles it will have.
   *
   * The Roles are the ones the task ends up with, so an override naming
   * another Role needs `iam:PassRole` on that one.
   */
  private authorize(
    starting: SimEcsStartingTask,
    input: SimRunTaskCommandInput,
    options: SimEcsRequestOptions | undefined,
  ): void {
    const { cluster, taskDefinition, request } = starting;

    simEcsAuthorizeTaggedCreate(
      this.authorizer,
      {
        operation: "RunTask",
        resource: taskDefinition.taskDefinitionArn,
        createdArn: this.taskArn.make(cluster.clusterName, "*"),
        tags: input.tags,
        conditions: { [simEcsClusterCondition]: cluster.clusterArn },
      },
      options,
    );
    this.authorizer.authorizePassRole(
      [
        request.overrides.taskRoleArn ?? taskDefinition.settings.taskRoleArn,
        request.overrides.executionRoleArn ??
          taskDefinition.settings.executionRoleArn,
      ],
      options,
    );
  }

  /**
   * Start the tasks, or report the ones an earlier request with the same
   * client token started.
   */
  private startOrRepeat(
    starting: SimEcsStartingTask,
    input: SimRunTaskCommandInput,
  ): readonly SimEcsTaskDetail[] {
    const { cluster, taskDefinition } = starting;
    const { clusterName } = cluster;
    const at = this.background.now();
    const remembered = this.tokens.find(clusterName, input, at);

    if (remembered !== undefined) {
      return remembered.repeat(input);
    }

    const tasks = Array.from({ length: starting.request.count }, () =>
      this.startTask(starting, input),
    );

    this.tokens.remember({ clusterName, input, taskDefinition, tasks, at });

    return tasks.map((task) => task.toOutput({ tags: true }));
  }

  private startTask(
    starting: SimEcsStartingTask,
    input: SimRunTaskCommandInput,
  ): SimEcsTask {
    const task = this.taskFactory.make({
      cluster: starting.cluster,
      taskDefinition: starting.taskDefinition,
      createdAt: this.background.now(),
      group: input.group,
      startedBy: input.startedBy,
      launch: starting.request.launch,
      overrides: starting.request.overrides,
      tags: simEcsTaskTags({
        source: starting.request.tagSource,
        taskDefinitionTags: starting.taskDefinition.tags.toOutput(),
        requestTags: input.tags,
        managedTags: simEcsManagedTags(
          input.enableECSManagedTags,
          starting.cluster.clusterName,
        ),
      }),
    });

    this.tasks.put(task);
    this.runner.start({
      task,
      taskDefinition: starting.taskDefinition,
      overrides: starting.request.overrides,
    });

    return task;
  }
}
