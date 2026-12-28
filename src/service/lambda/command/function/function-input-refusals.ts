import { SimLambdaInvalidParameterValueException } from "../../error/sim-lambda.error.js";

const codeEncryption = "encrypting a deployment package is not simulated";
const managedInstances = "Lambda Managed Instances are not simulated";

/**
 * The inputs simulated Lambda has no behaviour for, and why each is refused.
 *
 * Accepting one would let a test pass on a function that is configured
 * differently from the deployed one.
 */
const unsimulatedInputs: ReadonlyMap<string, string> = new Map([
  ["AcceleratorConfig", managedInstances],
  ["CapacityProviderConfig", managedInstances],
  ["CodeSigningConfigArn", "code signing is not simulated"],
  ["DurableConfig", "durable functions are not simulated"],
  ["FileSystemConfigs", "file systems are not simulated"],
  ["ImageConfig", "a container image is never run"],
  ["KMSKeyArn", "encrypting a function's environment is not simulated"],
  ["Layers", "layers are not simulated, and no code is read from one"],
  ["PublishTo", managedInstances],
  ["RuntimeConfig", "customer-managed runtimes are not simulated"],
  ["SnapStart", "execution environment snapshots are not simulated"],
  ["SourceKMSKeyArn", codeEncryption],
  ["TenancyConfig", "tenant isolation is not simulated"],
  ["VpcConfig", "VPC networking is not simulated"],
]);

/**
 * Refuse a function input this simulation has no behaviour for, by name.
 *
 * An input stating the default is passed: an empty list or string, a
 * `VpcConfig` naming no subnets, or a `SnapStart` applying to nothing. That is
 * how real Lambda is told to take a setting away.
 */
export function refuseUnsimulatedFunctionInput(input: object): void {
  for (const [name, value] of Object.entries(input)) {
    const reason = unsimulatedInputs.get(name);

    if (reason !== undefined && !statesDefault(value)) {
      throw new SimLambdaInvalidParameterValueException(
        `${name} on a function is not simulated: ${reason}`,
      );
    }
  }
}

function statesDefault(value: unknown): boolean {
  if (typeof value === "object" && value !== null) {
    return Object.values(value).every((member) => statesDefault(member));
  }

  return value === undefined || ["", "None", false].includes(value as string);
}
