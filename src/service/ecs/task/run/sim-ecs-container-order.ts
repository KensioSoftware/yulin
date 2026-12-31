import type { SimEcsContainerDefinition } from "../../task-definition/container/sim-ecs-container-definition.js";
import type { SimEcsContainerDependency } from "../../task-definition/container/sim-ecs-container-parts.js";

/**
 * What came of a container a task reached.
 *
 * One that nothing is bound to is `unsimulated`, and one whose dependency was
 * not met is `blocked`.
 */
export type SimEcsContainerOutcome =
  | "exited"
  | "failed"
  | "unsimulated"
  | "blocked";

/**
 * The outcomes that meet each `dependsOn` condition.
 *
 * An unsimulated container meets every one of them, so a definition with a log
 * router or an agent that no handler is bound to still runs the rest of its
 * containers. `HEALTHY` is met by a handler that returned, since there is no
 * health check command to run.
 */
const metBy: ReadonlyMap<string, readonly SimEcsContainerOutcome[]> = new Map([
  ["START", ["exited", "failed", "unsimulated"]],
  ["COMPLETE", ["exited", "failed", "unsimulated"]],
  ["SUCCESS", ["exited", "unsimulated"]],
  ["HEALTHY", ["exited", "unsimulated"]],
]);

/**
 * The conditions met while the dependency is still running, so the two
 * containers run alongside each other.
 */
const metWhileRunning: ReadonlySet<string | undefined> = new Set([
  "START",
  "HEALTHY",
]);

/**
 * The order the containers of one simulated task run in.
 *
 * Containers run one at a time here, where real ones overlap. The order keeps
 * to what overlapping would allow. A container runs after the ones it depends
 * on, and one that is not essential runs before the essential ones, because
 * the task ends when the first essential container does. Every container that
 * would have been running by then is run. One still waiting at that point
 * never starts.
 */
export class SimEcsContainerOrder {
  private readonly outcomes = new Map<string, SimEcsContainerOutcome>();
  private readonly containers: readonly SimEcsContainerDefinition[];

  constructor(containers: readonly SimEcsContainerDefinition[]) {
    this.containers = containers;
  }

  /**
   * Record what came of a container.
   */
  settle(name: string, outcome: SimEcsContainerOutcome): void {
    this.outcomes.set(name, outcome);
  }

  /**
   * The next container to run, or nothing where no other can start.
   */
  next(): SimEcsContainerDefinition | undefined {
    const ready = this.waiting().filter((container) => this.isReady(container));

    return ready.find((container) => !container.isEssential) ?? ready[0];
  }

  /**
   * The containers that would be running alongside the one given.
   *
   * They have started by the time it exits, so its exit does not keep them
   * from running.
   */
  alongside(
    running: SimEcsContainerDefinition,
  ): readonly SimEcsContainerDefinition[] {
    const together: SimEcsContainerDefinition[] = [];
    let found: SimEcsContainerDefinition | undefined = running;

    while (found !== undefined) {
      together.push(found);
      found = this.waiting().find(
        (candidate) =>
          !together.includes(candidate) &&
          candidate.dependsOn.every((dependency) =>
            this.isMetWith(dependency, together),
          ),
      );
    }

    return together.slice(1);
  }

  /**
   * The containers that have not been reached.
   */
  waiting(): readonly SimEcsContainerDefinition[] {
    return this.containers.filter(({ name }) => !this.outcomes.has(name));
  }

  /**
   * The first dependency of a container that will not be met.
   */
  unmetDependency(
    container: SimEcsContainerDefinition,
  ): SimEcsContainerDependency | undefined {
    return container.dependsOn.find((dependency) => !this.isMet(dependency));
  }

  private isReady(container: SimEcsContainerDefinition): boolean {
    return this.unmetDependency(container) === undefined;
  }

  private isMet(dependency: SimEcsContainerDependency): boolean {
    const outcome = this.outcomes.get(dependency.containerName ?? "");
    const accepted = metBy.get(dependency.condition ?? "") ?? [];

    return outcome !== undefined && accepted.includes(outcome);
  }

  private isMetWith(
    dependency: SimEcsContainerDependency,
    together: readonly SimEcsContainerDefinition[],
  ): boolean {
    return (
      this.isMet(dependency) ||
      (metWhileRunning.has(dependency.condition) &&
        together.some(({ name }) => name === dependency.containerName))
    );
  }
}
