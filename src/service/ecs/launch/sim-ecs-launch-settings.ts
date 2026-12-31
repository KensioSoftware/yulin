import {
  SimEcsClientException,
  SimEcsInvalidParameterException,
} from "../error/sim-ecs.error.js";
import type { SimEcsTaskDefinition } from "../task-definition/sim-ecs-task-definition.js";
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

  constructor(declared: SimEcsLaunchSettingsType) {
    this.settings = structuredClone(
      Object.fromEntries(
        simEcsLaunchSettingNames
          // oxlint-disable-next-line security/detect-object-injection -- fixed setting names.
          .map((name) => [name, declared[name]] as const)
          .filter(([, value]) => value !== undefined),
      ),
    );

    this.refuseBothCapacities();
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

    simEcsRefuseUnfitNetwork(
      this.settings.networkConfiguration,
      taskDefinition,
    );
  }

  /**
   * These settings with the ones an update supplied laid over them.
   *
   * A strategy replaces the launch type and a launch type the strategy, since
   * a service has one or the other. An empty strategy takes the service back
   * to its launch type.
   */
  updatedWith(changes: SimEcsLaunchSettingsType): SimEcsLaunchSettings {
    const current = this.settings;
    const replacesLaunchType =
      (changes.capacityProviderStrategy ?? []).length > 0;

    return new SimEcsLaunchSettings({
      ...current,
      ...(replacesLaunchType && { launchType: undefined }),
      ...new SimEcsLaunchSettings(changes).settings,
    });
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

    if (this.strategy.some((item) => item.capacityProvider === undefined)) {
      throw new SimEcsClientException(
        "Each item of a capacityProviderStrategy names a capacityProvider.",
      );
    }
  }
}
