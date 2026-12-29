import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import {
  SimLogsInvalidParameterException,
  SimLogsResourceNotFoundException,
} from "../error/sim-logs.error.js";
import { simLogsParsedLogGroupArn } from "../group/sim-logs-arn.js";
import { requiredSimLogsLogGroupName } from "../group/sim-logs-log-group-name.js";

/**
 * The two ways a read of log events names its log group.
 */
export interface SimLogsIdentifiedGroupInput {
  readonly logGroupName?: string | undefined;
  readonly logGroupIdentifier?: string | undefined;
}

/**
 * The name of the log group a read asked for, by name or by identifier.
 *
 * An identifier is a name or an ARN without a trailing `:*`. An ARN naming
 * another Account is how a monitoring Account reads a source Account's logs.
 * Cross-account observability is absent here, and that group is not found.
 */
export function requiredSimLogsIdentifiedGroupName(
  input: SimLogsIdentifiedGroupInput,
  scope: SimAwsAccountRegionScope,
): string {
  const { logGroupName, logGroupIdentifier } = input;

  if (logGroupIdentifier === undefined) {
    return requiredSimLogsLogGroupName(logGroupName);
  }

  if (logGroupName !== undefined) {
    throw new SimLogsInvalidParameterException(
      "Only one of logGroupName or logGroupIdentifier can be specified.",
    );
  }

  return logGroupIdentifier.startsWith("arn:")
    ? nameInArn(logGroupIdentifier, scope)
    : requiredSimLogsLogGroupName(logGroupIdentifier);
}

function nameInArn(arn: string, scope: SimAwsAccountRegionScope): string {
  const parsed = simLogsParsedLogGroupArn(arn);

  if (parsed === undefined || arn.endsWith("*")) {
    throw new SimLogsInvalidParameterException(
      `logGroupIdentifier ${JSON.stringify(arn)} is not a log group name or a ` +
        "log group ARN without a trailing :*.",
    );
  }

  if (
    parsed.accountId !== scope.accountId ||
    parsed.regionName !== scope.regionName
  ) {
    throw new SimLogsResourceNotFoundException(
      "The specified log group does not exist.",
    );
  }

  return requiredSimLogsLogGroupName(parsed.logGroupName);
}
