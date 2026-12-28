import { SimLogsUnsupportedOperationException } from "../error/sim-logs.error.js";

/**
 * A refusal for a CloudWatch Logs Resource type this simulation has no
 * implementation for.
 *
 * The Stack lifecycle reads this differently from an ordinary failure. The
 * Resource is recorded as a skip and stepped over, and the rest of the Stack
 * still deploys and still tears down.
 */
export function unsupportedSimLogsResourceType(
  resourceTypeName: string,
  operationSuffix: string,
): Error {
  return new Error(
    `Unsupported sim CloudWatch Logs CloudFormation Resource ` +
      `${resourceTypeName}${operationSuffix}`,
  );
}

/**
 * The error a Resource that could not be created is reported with.
 *
 * Something the service refused because the simulation has no implementation
 * for it skips the Resource, and the rest of the Stack deploys. Any other error
 * is one an account would have given too, and is left as it is.
 */
export function skippedSimLogsResourceError(
  logicalId: string,
  error: unknown,
): unknown {
  if (!(error instanceof SimLogsUnsupportedOperationException)) {
    return error;
  }

  return new Error(
    `Unsupported sim CloudWatch Logs CloudFormation Resource ` +
      `${logicalId}: ${error.message}`,
    { cause: error },
  );
}
