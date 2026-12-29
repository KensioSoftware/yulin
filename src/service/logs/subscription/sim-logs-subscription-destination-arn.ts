import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import { SimLogsInvalidParameterException } from "../error/sim-logs.error.js";

/**
 * Refuse a destination outside the filter's own Account and Region.
 *
 * Real CloudWatch Logs takes a function or a stream "belonging to the same
 * account as the subscription filter". It reaches another Account through a
 * logical destination, which has an ARN of its own.
 */
export function refuseForeignSimLogsDestination(
  destinationArn: string,
  destination: { readonly accountId: string; readonly regionName: string },
  scope: SimAwsAccountRegionScope,
): void {
  if (destination.accountId !== scope.accountId) {
    throw new SimLogsInvalidParameterException(
      `${destinationArn} is in Account ${destination.accountId}, and a ` +
        `destination has to belong to the same Account as the subscription ` +
        `filter, which is ${scope.accountId}. Real CloudWatch Logs reaches ` +
        `another Account through a logical destination instead.`,
    );
  }

  if (destination.regionName !== scope.regionName) {
    throw new SimLogsInvalidParameterException(
      `${destinationArn} is in Region ${destination.regionName}, and a ` +
        `destination has to be in the same Region as the log group, which ` +
        `is in ${scope.regionName}.`,
    );
  }
}
