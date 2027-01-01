import { SimEcsInvalidParameterException } from "../error/sim-ecs.error.js";
import type { SimEcsTaskDefinition } from "../task-definition/sim-ecs-task-definition.js";
import { simEcsRefuseInvalidStrategy } from "./sim-ecs-capacity-strategy.js";
import type {
  SimEcsCapacityProviderStrategyItem,
  SimEcsLaunchSettingsType,
} from "./sim-ecs-launch-settings.type.js";
import {
  simEcsRefuseInvalidNetwork,
  simEcsRefuseUnfitNetwork,
} from "./sim-ecs-network-configuration.js";

/**
 * The names of the launch settings a request may carry.
 */
export const simEcsLaunchSettingNames = [
  "launchType",
  "capacityProviderStrategy",
  "platformVersion",
  "networkConfiguration",
  "enableExecuteCommand",
] as const;

/**
 * The capacity providers AWS supplies, both of which run tasks on Fargate.
 */
const fargateProviders: ReadonlySet<string | undefined> = new Set([
  "FARGATE",
  "FARGATE_SPOT",
]);

/**
 * How a request asked for its tasks to be launched.
 *
 * A simulated task runs in this process, on no capacity and in no network.
 * These settings are read all the same, because ECS refuses a request whose
 * settings contradict each other or the task definition, and because a
 * described task or service reports them.
 */
export class SimEcsLaunchSettings {
  private readonly settings: SimEcsLaunchSettingsType;

  /**
   * The launch type to go back to once a strategy is taken off a service.
   */
  private readonly ownLaunchType: string | undefined;

  constructor(
    declared: SimEcsLaunchSettingsType,
    ownLaunchType: string | undefined = declared.launchType,
  ) {
    this.ownLaunchType = ownLaunchType;
    this.settings = structuredClone(
      Object.fromEntries(
        simEcsLaunchSettingNames
          // oxlint-disable-next-line security/detect-object-injection -- fixed setting names.
          .map((name) => [name, declared[name]] as const)
          .filter(([, value]) => value !== undefined),
      ),
    );

    this.refuseBothCapacities();
    simEcsRefuseInvalidStrategy(this.strategy);
    simEcsRefuseInvalidNetwork(this.settings.networkConfiguration);
  }

  /**
   * The capacity provider a task is reported on, where a strategy named one.
   *
   * Real ECS spreads tasks over the providers by base and weight. The one
   * reported here is the one the first task would go to.
   */
  get capacityProviderName(): string | undefined {
    return this.strategy.toSorted(
      (one, other) =>
        (other.base ?? 0) - (one.base ?? 0) ||
        (other.weight ?? 0) - (one.weight ?? 0),
    )[0]?.capacityProvider;
  }

  /**
   * The launch type a task is reported with.
   *
   * A task on a Fargate capacity provider reports `FARGATE`, as it does on
   * AWS. A request that says neither reports none.
   */
  get launchType(): string | undefined {
    if (fargateProviders.has(this.capacityProviderName)) {
      return "FARGATE";
    }

    return this.settings.launchType;
  }

  /**
   * Refuse a task definition these settings could not launch.
   */
  refuseUnfit(taskDefinition: SimEcsTaskDefinition): void {
    if (
      this.launchType === "FARGATE" &&
      !taskDefinition.settings.supportsFargate
    ) {
      throw new SimEcsInvalidParameterException(
        `Task definition does not support launch_type FARGATE. Fargate needs ` +
          `the awsvpc network mode, and cpu and memory for the whole task, ` +
          `on ${taskDefinition.taskDefinitionArn}.`,
      );
    }

    if (
      this.launchType !== undefined &&
      this.launchType !== "FARGATE" &&
      this.settings.platformVersion !== undefined
    ) {
      throw new SimEcsInvalidParameterException(
        `A platformVersion is for tasks on Fargate, and these have the ` +
          `launch type ${this.launchType}.`,
      );
    }

    simEcsRefuseUnfitNetwork(
      this.settings.networkConfiguration,
      taskDefinition,
    );
  }

  /**
   * These settings with the ones an update supplied laid over them.
   *
   * A strategy stands in for the launch type, since a service has one or the
   * other. An empty strategy takes the service back to the launch type it was
   * created with.
   */
  updatedWith(changes: SimEcsLaunchSettingsType): SimEcsLaunchSettings {
    const { capacityProviderStrategy: strategy } = changes;

    return new SimEcsLaunchSettings(
      {
        ...this.settings,
        ...(strategy !== undefined && {
          launchType: strategy.length > 0 ? undefined : this.ownLaunchType,
        }),
        ...new SimEcsLaunchSettings(changes).settings,
      },
      this.ownLaunchType,
    );
  }

  /**
   * These settings as a described service reports them.
   */
  toOutput(): SimEcsLaunchSettingsType {
    return structuredClone(this.settings);
  }

  private get strategy(): readonly SimEcsCapacityProviderStrategyItem[] {
    return this.settings.capacityProviderStrategy ?? [];
  }

  private refuseBothCapacities(): void {
    if (this.settings.launchType !== undefined && this.strategy.length > 0) {
      throw new SimEcsInvalidParameterException(
        "Specifying both a launch type and capacity provider strategy is not " +
          "supported. Remove one and try again.",
      );
    }
  }
}
