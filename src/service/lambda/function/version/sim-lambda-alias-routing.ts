import type { SimRandom } from "../../../../util/random/sim-random.js";
import {
  SimLambdaInvalidParameterValueException,
  SimLambdaValidationException,
} from "../../error/sim-lambda.error.js";

/**
 * Minimal structural `RoutingConfig`, as CreateAlias and UpdateAlias take one
 * and as an alias's configuration reports one.
 */
export interface SimLambdaAliasRoutingConfig {
  readonly AdditionalVersionWeights?:
    | Readonly<Record<string, number>>
    | undefined;
}

/**
 * The second version an alias sends part of its traffic to, and the part it
 * sends, from 0 to 1.
 */
export interface SimLambdaAliasRoute {
  readonly functionVersion: string;
  readonly weight: number;
}

/**
 * Validate the `RoutingConfig` of a request, which names at most one version
 * beside the alias's own.
 */
export function requireLambdaAliasRoute(
  config: SimLambdaAliasRoutingConfig,
): SimLambdaAliasRoute | undefined {
  const [route, ...others] = Object.entries(
    config.AdditionalVersionWeights ?? {},
  );

  if (others.length > 0) {
    throw new SimLambdaInvalidParameterValueException(
      "Number of items in AdditionalVersionWeights cannot be greater than 1",
    );
  }

  if (route === undefined) {
    return undefined;
  }

  const [functionVersion, weight] = route;

  if (!/^\d+$/.test(functionVersion) || !(weight >= 0 && weight <= 1)) {
    throw new SimLambdaValidationException(
      `1 validation error detected: Value '{${functionVersion}=${String(weight)}}' ` +
        "at 'routingConfig.additionalVersionWeights' failed to satisfy " +
        "constraint: Map keys must satisfy regular expression pattern: [0-9]+, " +
        "Map value must be between 0.0 and 1.0",
    );
  }

  return { functionVersion, weight };
}

/**
 * The `RoutingConfig` an alias reports, for one that splits its traffic.
 */
export function simLambdaAliasRoutingOutput(
  route: SimLambdaAliasRoute | undefined,
): { RoutingConfig?: SimLambdaAliasRoutingConfig } {
  return route === undefined
    ? {}
    : {
        RoutingConfig: {
          AdditionalVersionWeights: { [route.functionVersion]: route.weight },
        },
      };
}

/**
 * The version one invocation runs, given the alias's own version and the route
 * it splits its traffic with. Each invocation is decided on its own, as real
 * Lambda decides it, so a weight is a probability.
 */
export function simLambdaAliasInvokedVersion(
  functionVersion: string,
  route: SimLambdaAliasRoute | undefined,
  random: SimRandom,
): string {
  return route !== undefined && random.next() < route.weight
    ? route.functionVersion
    : functionVersion;
}
