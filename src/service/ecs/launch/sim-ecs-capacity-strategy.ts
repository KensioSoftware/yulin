import {
  SimEcsClientException,
  SimEcsInvalidParameterException,
} from "../error/sim-ecs.error.js";
import type { SimEcsCapacityProviderStrategyItem } from "./sim-ecs-launch-settings.type.js";

const maximumProviders = 20;
const maximumBase = 100_000;
const maximumWeight = 1000;

/**
 * Refuse a capacity provider strategy ECS could place no tasks with.
 *
 * An empty strategy is let through, since that is how an update takes a
 * service off its capacity providers.
 *
 * https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_CapacityProviderStrategyItem.html
 */
export function simEcsRefuseInvalidStrategy(
  strategy: readonly SimEcsCapacityProviderStrategyItem[],
): void {
  for (const item of strategy) {
    refuseInvalidItem(item);
  }

  if (strategy.length > maximumProviders) {
    throw new SimEcsInvalidParameterException(
      `A capacityProviderStrategy names at most ${String(maximumProviders)} ` +
        `capacity providers.`,
    );
  }

  if (strategy.filter((item) => (item.base ?? 0) > 0).length > 1) {
    throw new SimEcsInvalidParameterException(
      "Only one capacity provider in a capacityProviderStrategy can have a " +
        "base.",
    );
  }

  if (
    strategy.length > 1 &&
    strategy.every((item) => (item.weight ?? 0) === 0)
  ) {
    throw new SimEcsInvalidParameterException(
      "At least one capacity provider in a capacityProviderStrategy needs a " +
        "weight greater than zero.",
    );
  }
}

function refuseInvalidItem(item: SimEcsCapacityProviderStrategyItem): void {
  if (item.capacityProvider === undefined) {
    throw new SimEcsClientException(
      "Each item of a capacityProviderStrategy names a capacityProvider.",
    );
  }

  refuseOutOfRange("base", item.base, maximumBase);
  refuseOutOfRange("weight", item.weight, maximumWeight);
}

function refuseOutOfRange(
  name: string,
  value: number | undefined,
  maximum: number,
): void {
  if (
    value !== undefined &&
    (!Number.isSafeInteger(value) || value < 0 || value > maximum)
  ) {
    throw new SimEcsInvalidParameterException(
      `The ${name} of a capacity provider is a whole number from 0 to ` +
        `${String(maximum)}.`,
    );
  }
}
