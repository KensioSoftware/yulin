import { SimEcsInvalidParameterException } from "../error/sim-ecs.error.js";
import type { SimEcsTaskDefinition } from "../task-definition/sim-ecs-task-definition.js";
import type { SimEcsNetworkConfiguration } from "./sim-ecs-launch-settings.type.js";

const maximumSubnets = 16;
const maximumSecurityGroups = 5;
const publicIpSettings: ReadonlySet<string> = new Set(["ENABLED", "DISABLED"]);

/**
 * Refuse a network configuration no request could launch a task with.
 *
 * The subnets and security groups are identifiers here. There is no simulated
 * VPC to look them up in.
 */
export function simEcsRefuseInvalidNetwork(
  network: SimEcsNetworkConfiguration | undefined,
): void {
  if (network?.awsvpcConfiguration === undefined) {
    return;
  }

  const {
    subnets = [],
    securityGroups = [],
    assignPublicIp = "DISABLED",
  } = network.awsvpcConfiguration;

  if (subnets.length === 0 || subnets.length > maximumSubnets) {
    throw new SimEcsInvalidParameterException(
      `networkConfiguration names from 1 to ${String(maximumSubnets)} subnets.`,
    );
  }

  if (securityGroups.length > maximumSecurityGroups) {
    throw new SimEcsInvalidParameterException(
      `networkConfiguration names at most ` +
        `${String(maximumSecurityGroups)} security groups.`,
    );
  }

  if (!publicIpSettings.has(assignPublicIp)) {
    throw new SimEcsInvalidParameterException(
      `assignPublicIp is ENABLED or DISABLED, and this one is ` +
        `${assignPublicIp}.`,
    );
  }
}

/**
 * Refuse a network configuration that does not go with the task definition.
 *
 * A task definition on the `awsvpc` network mode needs one, because each of
 * its tasks has a network interface of its own. Every other mode takes none.
 */
export function simEcsRefuseUnfitNetwork(
  network: SimEcsNetworkConfiguration | undefined,
  taskDefinition: SimEcsTaskDefinition,
): void {
  const usesAwsVpc = taskDefinition.settings.networkMode === "awsvpc";
  const awsvpc = network?.awsvpcConfiguration;

  if (usesAwsVpc && awsvpc === undefined) {
    throw new SimEcsInvalidParameterException(
      "Network Configuration must be provided when networkMode 'awsvpc' is " +
        "specified.",
    );
  }

  if (!usesAwsVpc && awsvpc !== undefined) {
    throw new SimEcsInvalidParameterException(
      "Network Configuration is not valid for the given networkMode of this " +
        "task definition.",
    );
  }
}
