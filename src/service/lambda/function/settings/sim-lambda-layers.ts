import { SimLambdaInvalidParameterValueException } from "../../error/sim-lambda.error.js";
import { isSimParametersSecretsLayer } from "../extension/sim-parameters-secrets-layer.js";

/**
 * Validate the layers a request states.
 *
 * No code is read from a layer. The one that can be stated is the AWS
 * Parameters and Secrets Lambda extension, which the simulation runs itself.
 * Accepting another would let a test pass on a function missing its code.
 */
export function requireLambdaLayers(
  layerArns: readonly string[] | undefined,
  regionName: string,
): readonly string[] | undefined {
  const unsimulated = layerArns?.filter(
    (layerArn) => !isSimParametersSecretsLayer(layerArn, regionName),
  );

  if (unsimulated !== undefined && unsimulated.length > 0) {
    throw new SimLambdaInvalidParameterValueException(
      `Layers on a function is not simulated for ${unsimulated.join(", ")}: ` +
        "the only layer simulated is the AWS Parameters and Secrets Lambda " +
        `extension, by the ARN AWS publishes it under in ${regionName}`,
    );
  }

  return layerArns?.slice();
}
