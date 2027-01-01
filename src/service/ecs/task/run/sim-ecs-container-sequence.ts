import type { SimEcsContainerDefinition } from "../../task-definition/container/sim-ecs-container-definition.js";
import type { SimEcsTask } from "../sim-ecs-task.js";
import {
  SimEcsContainerOrder,
  type SimEcsContainerOutcome,
} from "./sim-ecs-container-order.js";
import {
  simEcsBlockedContainerReason,
  simEcsUnreachedContainerReason,
} from "./sim-ecs-container-reason.js";

interface SimEcsContainerSequenceProperties {
  readonly task: SimEcsTask;
  readonly containers: readonly SimEcsContainerDefinition[];

  /**
   * Runs one container, and says what came of it.
   */
  readonly run: (
    declared: SimEcsContainerDefinition,
  ) => Promise<SimEcsContainerOutcome>;
}

/**
 * Takes a simulated task through its containers.
 *
 * A container that never gets its turn records why, whether that is a
 * dependency that failed or an essential container that ended the task first.
 */
export class SimEcsContainerSequence {
  private readonly task: SimEcsTask;
  private readonly run: SimEcsContainerSequenceProperties["run"];
  private readonly order: SimEcsContainerOrder;

  constructor(properties: SimEcsContainerSequenceProperties) {
    this.task = properties.task;
    this.run = properties.run;
    this.order = new SimEcsContainerOrder(properties.containers);
  }

  /**
   * Run every container the task gets to.
   */
  async complete(): Promise<void> {
    let next = this.order.next();

    while (next !== undefined) {
      const together = this.order.alongside(next);
      // Containers run one after another, so what a test sees is always in
      // the same order.
      // oxlint-disable-next-line no-await-in-loop
      const outcome = await this.reach(next);

      if (outcome !== "unsimulated" && next.isEssential) {
        // oxlint-disable-next-line no-await-in-loop
        await this.reachEach(together);
        this.recordUnreached(next);

        return;
      }

      next = this.order.next();
    }

    this.recordUnreached();
  }

  private async reachEach(
    containers: readonly SimEcsContainerDefinition[],
  ): Promise<void> {
    for (const container of containers) {
      if (this.order.unmetDependency(container) === undefined) {
        // oxlint-disable-next-line no-await-in-loop -- one after another, as above
        await this.reach(container);
      }
    }
  }

  /**
   * Run one container, unless the task was asked to stop before its turn.
   */
  private async reach(
    container: SimEcsContainerDefinition,
  ): Promise<SimEcsContainerOutcome> {
    const outcome = this.task.isStopRequested
      ? "blocked"
      : await this.run(container);

    this.order.settle(container.name, outcome);

    return outcome;
  }

  private recordUnreached(ended?: SimEcsContainerDefinition): void {
    if (this.task.isStopRequested) {
      return;
    }

    for (const container of this.order.waiting()) {
      this.recordOne(container, ended);
    }
  }

  private recordOne(
    container: SimEcsContainerDefinition,
    ended: SimEcsContainerDefinition | undefined,
  ): void {
    const record = this.task.container(container.name);

    if (ended !== undefined) {
      record.neverStarted(simEcsUnreachedContainerReason(ended.name));
      return;
    }

    const unmet = this.order.unmetDependency(container);

    if (unmet !== undefined) {
      record.blocked(simEcsBlockedContainerReason(unmet));
    }
  }
}
