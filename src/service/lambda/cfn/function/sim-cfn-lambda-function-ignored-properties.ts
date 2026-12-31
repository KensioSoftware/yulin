import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import { isSimParametersSecretsLayer } from "../../function/extension/sim-parameters-secrets-layer.js";
import {
  simCfnLambdaUnknownPropertyReason,
  simCfnLambdaUnsimulatedPropertyReasons,
} from "./sim-cfn-lambda-function-unsimulated-properties.js";

/**
 * The AWS::Lambda::Function properties this simulation acts on.
 */
const simulatedPropertyNames: ReadonlySet<string> = new Set([
  "Architectures",
  "Code",
  "DeadLetterConfig",
  "Description",
  "Environment",
  "EphemeralStorage",
  "FunctionName",
  "Handler",
  "LoggingConfig",
  "MemorySize",
  "PackageType",
  "RecursiveLoop",
  "ReservedConcurrentExecutions",
  "Role",
  "Runtime",
  "Tags",
  "Timeout",
  "TracingConfig",
]);

/**
 * Record every property of an AWS::Lambda::Function the function is created
 * without, for the test to read in `stack.ignoredProperties`.
 */
export function recordIgnoredLambdaFunctionProperties(
  resource: SimCfnResource,
  properties: SimCfnTemplateValueRecord,
): void {
  for (const name of Object.keys(properties)) {
    if (
      simulatedPropertyNames.has(name) ||
      (name === "Layers" && hasOnlySimulatedLayers(resource, properties))
    ) {
      continue;
    }

    const reason =
      simCfnLambdaUnsimulatedPropertyReasons.get(name) ??
      simCfnLambdaUnknownPropertyReason;

    resource.ignoreProperty(
      name,
      `AWS::Lambda::Function property ${name} is not simulated: ${reason}.`,
    );
  }
}

/**
 * Whether the simulation runs every layer the function names.
 */
function hasOnlySimulatedLayers(
  resource: SimCfnResource,
  properties: SimCfnTemplateValueRecord,
): boolean {
  return [properties["Layers"]]
    .flat()
    .every((layer) =>
      isSimParametersSecretsLayer(
        layer,
        resource.accountRegionScope.regionName,
      ),
    );
}
