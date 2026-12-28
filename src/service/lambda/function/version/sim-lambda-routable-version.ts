import { SimLambdaInvalidParameterValueException } from "../../error/sim-lambda.error.js";
import type { SimLambdaFunction } from "../sim-lambda-function.js";
import {
  requireLambdaAliasRoute,
  type SimLambdaAliasRoute,
  type SimLambdaAliasRoutingConfig,
} from "./sim-lambda-alias-routing.js";
import type { SimLambdaFunctionVersionStore } from "./sim-lambda-function-version-store.js";

interface SimLambdaRoutedAlias {
  readonly simFunction: SimLambdaFunction;

  /** What the alias has already, or for a new one the version it asks for. */
  readonly current: {
    readonly functionVersion: string;
    readonly route?: SimLambdaAliasRoute | undefined;
  };

  /** The version a request asked for, or nothing where it named none. */
  readonly functionVersion?: string | undefined;

  /** The weights a request gave, or nothing where it named none. */
  readonly routingConfig: SimLambdaAliasRoutingConfig | undefined;
}

/**
 * Ensure an alias can point at the version it is asked to, and answer with the
 * route it has beside that version.
 */
export function requireRoutableVersion(
  versions: SimLambdaFunctionVersionStore,
  alias: SimLambdaRoutedAlias,
): SimLambdaAliasRoute | undefined {
  const { simFunction, current, routingConfig } = alias;
  const functionVersion = alias.functionVersion ?? current.functionVersion;
  const route =
    routingConfig === undefined
      ? current.route
      : requireLambdaAliasRoute(routingConfig);

  versions.requireVersion(simFunction, functionVersion);

  if (route !== undefined) {
    requireVersionPair(versions, simFunction, [
      functionVersion,
      route.functionVersion,
    ]);
  }

  return route;
}

/**
 * Real Lambda asks for a second published version with the execution role and
 * dead-letter target of the first.
 */
function requireVersionPair(
  versions: SimLambdaFunctionVersionStore,
  simFunction: SimLambdaFunction,
  [functionVersion, additionalVersion]: readonly [string, string],
): void {
  if (additionalVersion === functionVersion) {
    throw new SimLambdaInvalidParameterValueException(
      `Invalid function version ${functionVersion}. Function version ` +
        `${functionVersion} is already included in routing configuration.`,
    );
  }

  versions.requireVersion(simFunction, additionalVersion);

  const primary = versions.require(simFunction, functionVersion);
  const additional = versions.require(simFunction, additionalVersion);

  if (
    primary.roleArn !== additional.roleArn ||
    primary.deadLetterTargetArn !== additional.deadLetterTargetArn
  ) {
    throw new SimLambdaInvalidParameterValueException(
      `Function versions ${functionVersion} and ${additionalVersion} ` +
        "must have the same execution role and dead-letter queue to share an " +
        "alias.",
    );
  }
}
