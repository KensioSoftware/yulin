import { SimEcsUnsimulatedInput } from "../../command/sim-ecs-unsimulated-input.js";
import { SimEcsInvalidParameterException } from "../../error/sim-ecs.error.js";
import type { SimEcsContainerDefinition } from "../../task-definition/container/sim-ecs-container-definition.js";
import type { SimEcsContainerDefinitions } from "../../task-definition/container/sim-ecs-container-definitions.js";
import type { SimEcsKeyValuePair } from "../../task-definition/container/sim-ecs-container-parts.js";
import type {
  SimEcsContainerOverrideType,
  SimEcsTaskOverrideType,
} from "./sim-ecs-task-override.type.js";

/**
 * What a `RunTask` request may override.
 *
 * The two Roles, the container environment and the container command change
 * what a bound handler sees. The CPU, memory and storage change nothing in
 * this process, and a described task reports them.
 */
const acceptedOverrides: readonly string[] = [
  "taskRoleArn",
  "executionRoleArn",
  "cpu",
  "memory",
  "ephemeralStorage",
  "containerOverrides",
];

const acceptedContainerOverrides: readonly string[] = [
  "name",
  "command",
  "environment",
  "cpu",
  "memory",
  "memoryReservation",
];

/**
 * How long all the overrides of one request may be, written as JSON.
 */
const maximumLength = 8192;

/**
 * The overrides one `RunTask` request made.
 *
 * A container override names the container it applies to, so an override
 * naming a container the task definition does not declare is refused. Real ECS
 * refuses it too, and it is worth refusing: the usual cause is a container
 * renamed in the definition and not in the test, where the override silently
 * doing nothing is the wrong answer.
 */
export class SimEcsTaskOverrides {
  private readonly declared: SimEcsTaskOverrideType;

  constructor(declared: SimEcsTaskOverrideType | undefined) {
    // Copied rather than held by reference, since the caller owns what it
    // passed in and the containers read it later, on background work.
    this.declared = structuredClone(declared ?? {});

    new SimEcsUnsimulatedInput("RunTask overrides").refuseUnaccepted(
      this.declared,
      acceptedOverrides,
    );

    for (const override of this.containerOverrides) {
      SimEcsTaskOverrides.refuseInvalidOverride(override);
    }

    this.refuseOversized();
  }

  private static refuseInvalidOverride(
    override: SimEcsContainerOverrideType,
  ): void {
    new SimEcsUnsimulatedInput("RunTask containerOverrides").refuseUnaccepted(
      override,
      acceptedContainerOverrides,
    );

    // Plain JavaScript can send anything here, whatever the type says.
    const command: unknown = override.command ?? [];

    if (
      !Array.isArray(command) ||
      command.some((part) => typeof part !== "string")
    ) {
      throw new SimEcsInvalidParameterException(
        "The command of a container override is a list of strings.",
      );
    }

    if (override.name === undefined && Object.keys(override).length > 0) {
      throw new SimEcsInvalidParameterException(
        "A container override needs the name of the container it applies to.",
      );
    }
  }

  /** The Role the request runs the task as, where it named one. */
  get taskRoleArn(): string | undefined {
    return this.declared.taskRoleArn;
  }

  /** The Role the request has the task's secrets read as, where it named one. */
  get executionRoleArn(): string | undefined {
    return this.declared.executionRoleArn;
  }

  /**
   * Refuse an override naming a container this task definition has not got.
   */
  refuseUnknownContainers(containers: SimEcsContainerDefinitions): void {
    for (const override of this.containerOverrides) {
      if (override.name !== undefined && !containers.has(override.name)) {
        throw new SimEcsInvalidParameterException(
          `The container override for ${override.name} does not name a ` +
            `container this task definition declares.`,
        );
      }
    }
  }

  /**
   * The environment variables overridden for one container.
   */
  environmentFor(containerName: string): readonly SimEcsKeyValuePair[] {
    return this.overrideFor(containerName)?.environment ?? [];
  }

  /**
   * The command one container runs, which is its own unless it is overridden.
   */
  commandFor(container: SimEcsContainerDefinition): readonly string[] {
    return this.overrideFor(container.name)?.command ?? container.command;
  }

  /**
   * These overrides as a described task reports them.
   *
   * Real ECS lists every container of the task, with its name alone where the
   * request overrode nothing.
   */
  toOutput(containers: SimEcsContainerDefinitions): SimEcsTaskOverrideType {
    return structuredClone({
      ...this.declared,
      containerOverrides: containers
        .all()
        .map(({ name }) => this.overrideFor(name) ?? { name }),
    });
  }

  private get containerOverrides(): readonly SimEcsContainerOverrideType[] {
    return this.declared.containerOverrides ?? [];
  }

  private overrideFor(
    containerName: string,
  ): SimEcsContainerOverrideType | undefined {
    return this.containerOverrides.find(
      (candidate) => candidate.name === containerName,
    );
  }

  private refuseOversized(): void {
    if (JSON.stringify(this.declared).length > maximumLength) {
      throw new SimEcsInvalidParameterException(
        `The overrides of one request take at most ${String(maximumLength)} ` +
          `characters as JSON.`,
      );
    }
  }
}
