import type { BackgroundScheduler } from "../../../../util/background/background.js";
import type { SimEcsServiceTargets } from "../load-balancer/sim-ecs-service-targets.js";
import type { SimEcsServiceServers } from "../serve/sim-ecs-service-servers.js";
import type { SimEcsTaskStopCode } from "../../task/sim-ecs-task-detail.js";
import type { SimEcsTask } from "../../task/sim-ecs-task.js";
import type { SimEcsServiceConsumers } from "../consume/sim-ecs-service-consumers.js";
import type { SimEcsService } from "../sim-ecs-service.js";
import type { SimEcsServiceDeployment } from "./sim-ecs-service-deployment.js";
import {
  SimEcsServiceTaskStarter,
  type SimEcsServiceTaskStarterProperties,
} from "./sim-ecs-service-task-starter.js";

/**
 * What keeping a service's tasks running takes, which is what starting one
 * takes: everything here beyond the starter is done with the same things.
 */
type SimEcsServiceTasksProperties = SimEcsServiceTaskStarterProperties;

/**
 * Why a task of a service stopped, in each of the ways one does.
 */
const stoppedReasons = {
  scaledIn: "Task stopped by the service scaling in.",
  redeployed: "Task stopped by a new deployment of the service.",
} as const;

/**
 * Keeps a simulated ECS service's tasks at the count it wants.
 *
 * This is where the modelling decision that runs through simulated services
 * lives. A desired count of three cannot mean three copies of one in-process
 * handler, because Yulin runs in a single Node.js process and there are no
 * containers to copy, so the count is kept as state: three tasks exist, are
 * reported as running, and hold a record of every container their definition
 * declares. The handler bound to a container is called once per request or per
 * poll rather than once per task.
 *
 * Starting a task takes until the simulator's background work reaches it, as it
 * does on real ECS. Stopping one is immediate, because there is nothing here to
 * drain.
 */
export class SimEcsServiceTasks {
  private readonly background: BackgroundScheduler;
  private readonly starter: SimEcsServiceTaskStarter;
  private readonly consumers: SimEcsServiceConsumers;
  private readonly servers: SimEcsServiceServers;
  private readonly targets: SimEcsServiceTargets;

  constructor(properties: SimEcsServiceTasksProperties) {
    this.background = properties.background;
    this.starter = new SimEcsServiceTaskStarter(properties);
    this.consumers = properties.consumers;
    this.servers = properties.servers;
    this.targets = properties.targets;
  }

  /**
   * Bring a service's tasks to the count it wants, starting or stopping them.
   *
   * A service scaled to nothing stops consuming and serving as well, since
   * there is no container left to be doing either. Scaling back out starts them
   * again, because the task that comes up brings its containers up as any first
   * task does.
   */
  reconcile(deployment: SimEcsServiceDeployment): void {
    const { service } = deployment;
    const shortfall = service.desiredCount - service.tasks.count;

    if (shortfall > 0) {
      this.starter.start(deployment, shortfall);
      return;
    }

    this.stopEach(
      service,
      service.tasks.takeNewest(-shortfall),
      stoppedReasons.scaledIn,
    );

    if (service.tasks.count === 0) {
      this.stopContainers(service);
    }
  }

  /**
   * Replace every task with one started from the revision the service is on.
   *
   * Real ECS replaces them a few at a time under a deployment configuration,
   * bringing new ones up before old ones go down. Nothing is served here yet
   * and nothing takes any time to start, so the replacement happens at once.
   */
  redeploy(deployment: SimEcsServiceDeployment): void {
    this.stopAll(deployment.service, stoppedReasons.redeployed);
    this.reconcile(deployment);
  }

  /**
   * Stop one task at a caller's request, and start another in its place.
   *
   * The service still wants the same number of tasks, which is why stopping
   * one of them does not leave it with fewer.
   */
  replace(
    deployment: SimEcsServiceDeployment,
    task: SimEcsTask,
    reason: string,
  ): void {
    const { service } = deployment;

    service.tasks.take(task);
    this.stopEach(service, [task], reason, "UserInitiated");

    if (service.tasks.count === 0) {
      this.stopContainers(service);
    }

    this.reconcile(deployment);
  }

  /**
   * Stop every task a service is running, and give up holding them.
   *
   * The queue polling its containers were doing stops with them, the containers
   * that were answering requests stop answering, and the tasks leave the target
   * groups they were registered into. A redeploy comes back through here and
   * then starts again from the revision the service moved to, so a container
   * that stopped consuming or serving, or started, in the new revision is
   * treated accordingly.
   */
  stopAll(service: SimEcsService, reason: string): void {
    this.stopContainers(service);
    this.stopEach(service, service.tasks.takeAll(), reason);
  }

  private stopContainers(service: SimEcsService): void {
    this.consumers.stop(service);
    this.servers.stop(service);
  }

  private stopEach(
    service: SimEcsService,
    tasks: readonly SimEcsTask[],
    reason: string,
    stopCode: SimEcsTaskStopCode = "ServiceSchedulerInitiated",
  ): void {
    const at = this.background.now();

    for (const task of tasks) {
      task.requestStop(reason, stopCode);
      task.stop({ at, stopCode, reason });
    }

    this.targets.deregisterAll(service, tasks);
  }
}
