import { SimEcsClientException } from "../../error/sim-ecs.error.js";
import type { SimEcsContainerDefinition } from "./sim-ecs-container-definition.js";
import type { SimEcsContainerDependency } from "./sim-ecs-container-parts.js";

const conditions: readonly (string | undefined)[] = [
  "START",
  "COMPLETE",
  "SUCCESS",
  "HEALTHY",
];

/**
 * The conditions that wait for a container to exit.
 *
 * An essential container cannot be waited for this way, because the task stops
 * when it exits.
 */
const exitConditions: ReadonlySet<string | undefined> = new Set([
  "COMPLETE",
  "SUCCESS",
]);

/**
 * Refuse `dependsOn` entries that could never be met.
 *
 * https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_ContainerDependency.html
 */
export function simEcsRefuseInvalidDependencies(
  containers: readonly SimEcsContainerDefinition[],
): void {
  for (const container of containers) {
    for (const dependency of container.dependsOn) {
      refuseInvalidDependency(container, dependency, containers);
    }
  }

  refuseCycle(containers);
}

function refuseInvalidDependency(
  container: SimEcsContainerDefinition,
  { containerName, condition }: SimEcsContainerDependency,
  containers: readonly SimEcsContainerDefinition[],
): void {
  const target = containers.find(({ name }) => name === containerName);
  const dependency = `Container ${container.name} depends on ${String(containerName)}`;

  if (target === undefined) {
    throw new SimEcsClientException(
      `${dependency}, which this task definition does not declare.`,
    );
  }

  if (!conditions.includes(condition)) {
    throw new SimEcsClientException(
      `${dependency} with the condition ${String(condition)}. A condition is ` +
        `one of ${conditions.join(", ")}.`,
    );
  }

  if (target.isEssential && exitConditions.has(condition)) {
    throw new SimEcsClientException(
      `${dependency} with the condition ${String(condition)}, which cannot ` +
        `be used on an essential container.`,
    );
  }

  if (condition === "HEALTHY" && !target.hasHealthCheck) {
    throw new SimEcsClientException(
      `${dependency} with the condition HEALTHY, and it has no healthCheck.`,
    );
  }
}

/**
 * Refuse containers that wait for each other.
 *
 * Each pass takes away the containers with nothing left to wait for. Whatever
 * remains once a pass takes none away is a cycle, or waits for one.
 */
function refuseCycle(containers: readonly SimEcsContainerDefinition[]): void {
  let waiting = containers;
  let before: number;

  do {
    const held = waiting;

    before = held.length;
    waiting = held.filter((container) =>
      container.dependsOn.some((dependency) =>
        held.some(({ name }) => name === dependency.containerName),
      ),
    );
  } while (waiting.length < before);

  if (waiting.length > 0) {
    throw new SimEcsClientException(
      `These containers depend on each other in a cycle: ` +
        `${waiting.map(({ name }) => name).join(", ")}.`,
    );
  }
}
