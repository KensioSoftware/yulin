import { isDeepStrictEqual } from "node:util";
import type { BackgroundScheduler } from "../../../../util/background/background.js";
import type { SimEcsLaunchSettings } from "../../launch/sim-ecs-launch-settings.js";
import type { SimEcsServiceDeployment } from "../../service/run/sim-ecs-service-deployment.js";
import type { SimEcsServiceTasks } from "../../service/run/sim-ecs-service-tasks.js";
import { SimEcsServiceRevision } from "../../service/sim-ecs-service-revision.js";
import type { SimEcsService } from "../../service/sim-ecs-service.js";
import { requiredRunnableTaskDefinition } from "../../task-definition/sim-ecs-runnable-task-definition.js";
import type { SimEcsTaskDefinitionStore } from "../../task-definition/sim-ecs-task-definition-store.js";
import type { SimEcsTaskDefinition } from "../../task-definition/sim-ecs-task-definition.js";
import type { SimEcsServiceCommandContext } from "../sim-ecs-command-context.js";
import type { SimEcsUpdateServiceRequest } from "./update-service-request.js";

/**
 * Applies what an `UpdateService` request asked for to a service.
 *
 * The changes are not independent. A new desired count is reached by starting
 * or stopping tasks, while a new deployment replaces every task the service
 * holds, so the count has to be settled before the tasks are brought to it.
 */
export class SimEcsUpdatedService {
  private readonly background: BackgroundScheduler;
  private readonly taskDefinitions: SimEcsTaskDefinitionStore;
  private readonly serviceTasks: SimEcsServiceTasks;
  private readonly revision: SimEcsServiceRevision;

  constructor(context: SimEcsServiceCommandContext) {
    this.background = context.background;
    this.taskDefinitions = context.taskDefinitions;
    this.serviceTasks = context.serviceTasks;
    this.revision = new SimEcsServiceRevision(context);
  }

  /**
   * Whether tasks launched the old way have to be replaced to match the new.
   */
  private static launchesDifferently(
    before: SimEcsLaunchSettings,
    after: SimEcsLaunchSettings,
  ): boolean {
    const one = before.toOutput();
    const other = after.toOutput();

    return (
      one.platformVersion !== other.platformVersion ||
      !isDeepStrictEqual(one.networkConfiguration, other.networkConfiguration)
    );
  }

  /**
   * Apply an update to a service, and bring its tasks to what it now wants.
   *
   * Nothing about the service changes until the whole update has been checked.
   */
  apply(
    deployment: SimEcsServiceDeployment,
    request: SimEcsUpdateServiceRequest,
  ): void {
    const { service, taskDefinition } = deployment;
    const { launch } = service;
    const at = this.background.now();

    launch.updatedWith(request.settings).refuseUnfit(taskDefinition);
    service.settleOn(request.settings);

    if (request.desiredCount !== undefined) {
      service.scaleTo(request.desiredCount, at);
    }

    if (
      request.forcesDeployment ||
      taskDefinition.taskDefinitionArn !== service.taskDefinitionArn ||
      SimEcsUpdatedService.launchesDifferently(launch, service.launch)
    ) {
      service.deploy(taskDefinition.taskDefinitionArn, at);
      this.serviceTasks.redeploy(deployment);
      return;
    }

    this.serviceTasks.reconcile(deployment);
  }

  /**
   * The revision the service runs once this update has been applied.
   *
   * A request naming none leaves the service where it is.
   */
  revisionFor(
    service: SimEcsService,
    request: SimEcsUpdateServiceRequest,
  ): SimEcsTaskDefinition {
    if (request.taskDefinitionId === undefined) {
      return this.revision.of(service);
    }

    return requiredRunnableTaskDefinition(
      this.taskDefinitions.resolve(request.taskDefinitionId),
    );
  }
}
