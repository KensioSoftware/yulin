import { randomInt } from "node:crypto";
import type { SimEcsService } from "../sim-ecs-service.js";
import type { SimEcsServiceDeploymentDetail } from "../sim-ecs-service-detail.js";

/**
 * How many digits follow `ecs-svc/` in a deployment ID.
 */
const idDigits = 19;

/**
 * One deployment of a simulated ECS service.
 *
 * A service has one deployment at a time here. Its tasks are replaced all at
 * once, which leaves nothing of the deployment before.
 */
export class SimEcsServiceDeploymentRecord {
  /** The ID every task the deployment starts has as its `startedBy`. */
  public readonly id = `ecs-svc/${Array.from({ length: idDigits }, () =>
    randomInt(1, 10),
  ).join("")}`;

  private readonly createdAt: Date;
  private updatedAt: Date;

  constructor(createdAt: Date) {
    this.createdAt = createdAt;
    this.updatedAt = createdAt;
  }

  /**
   * Record that the deployment changed without being replaced.
   */
  touch(at: Date): void {
    this.updatedAt = at;
  }

  /**
   * This deployment as `DescribeServices` reports it.
   *
   * It is complete once every task the service wants is running.
   */
  toOutput(service: SimEcsService): SimEcsServiceDeploymentDetail {
    const { runningCount, pendingCount, failedCount } = service.tasks;
    const isComplete = runningCount === service.desiredCount;
    const { enableExecuteCommand: _exec, ...launch } =
      service.launch.toOutput();

    return {
      ...launch,
      id: this.id,
      status: "PRIMARY",
      taskDefinition: service.taskDefinitionArn,
      desiredCount: service.desiredCount,
      runningCount,
      pendingCount,
      failedTasks: failedCount,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      rolloutState: isComplete ? "COMPLETED" : "IN_PROGRESS",
      rolloutStateReason: `ECS deployment ${this.id} ${
        isComplete ? "completed" : "in progress"
      }.`,
    };
  }
}
