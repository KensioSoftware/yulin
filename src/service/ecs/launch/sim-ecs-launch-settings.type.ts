/**
 * Minimal structural sim ECS `awsvpc` configuration.
 *
 * https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_AwsVpcConfiguration.html
 */
export interface SimEcsAwsVpcConfiguration {
  readonly subnets?: readonly string[] | undefined;
  readonly securityGroups?: readonly string[] | undefined;
  readonly assignPublicIp?: string | undefined;
}

/**
 * Minimal structural sim ECS network configuration.
 *
 * https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_NetworkConfiguration.html
 */
export interface SimEcsNetworkConfiguration {
  readonly awsvpcConfiguration?: SimEcsAwsVpcConfiguration | undefined;
}

/**
 * Minimal structural sim ECS capacity provider strategy item.
 *
 * https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_CapacityProviderStrategyItem.html
 */
export interface SimEcsCapacityProviderStrategyItem {
  readonly capacityProvider?: string | undefined;
  readonly weight?: number | undefined;
  readonly base?: number | undefined;
}

/**
 * How a request asked for its tasks to be launched.
 *
 * `RunTask`, `CreateService` and `UpdateService` spell these the same way.
 */
export interface SimEcsLaunchSettingsType {
  readonly launchType?: string | undefined;
  readonly capacityProviderStrategy?:
    | readonly SimEcsCapacityProviderStrategyItem[]
    | undefined;
  readonly platformVersion?: string | undefined;
  readonly networkConfiguration?: SimEcsNetworkConfiguration | undefined;
  readonly enableExecuteCommand?: boolean | undefined;
}
