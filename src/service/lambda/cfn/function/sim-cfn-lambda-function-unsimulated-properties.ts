const managedInstances = "Lambda Managed Instances are not simulated";

/**
 * Real AWS::Lambda::Function properties this simulation does not act on, and
 * what the function does in place of each.
 */
export const simCfnLambdaUnsimulatedPropertyReasons: ReadonlyMap<
  string,
  string
> = new Map([
  ["CapacityProviderConfig", managedInstances],
  [
    "CodeSigningConfigArn",
    "the function's code is not checked for a signature",
  ],
  ["DurableConfig", "durable functions are not simulated"],
  [
    "FileSystemConfigs",
    "nothing is mounted, and the handler sees the host file system",
  ],
  ["FunctionScalingConfig", managedInstances],
  ["ImageConfig", "a container image is never run"],
  ["KmsKeyArn", "the function's environment is held in plaintext"],
  [
    "Layers",
    "only the AWS Parameters and Secrets Lambda extension is, by the ARN " +
      "published in the stack's Region, and a module another layer holds is " +
      "missing",
  ],
  ["PublishToLatestPublished", managedInstances],
  [
    "RuntimeManagementConfig",
    "handlers run on the Node.js version running the test",
  ],
  ["SnapStart", "execution environment snapshots are not simulated"],
  ["TenancyConfig", "tenant isolation is not simulated"],
  [
    "VpcConfig",
    "the function runs outside any network, and its requests are not limited " +
      "to one",
  ],
]);

/**
 * Why a property name this simulation has never heard of is recorded. A typo
 * and a property AWS added since look the same from here.
 */
export const simCfnLambdaUnknownPropertyReason =
  "it is not an AWS::Lambda::Function property this simulation knows";
