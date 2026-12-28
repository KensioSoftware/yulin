import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimAwsAccountRegionContainer } from "../../../aws/sim-aws-account-region-scope.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { simScopeIamAuthZ } from "../../../iam/authorize/sim-iam-region-auth-z.js";
import { SimLogsDeliveryNotPermitted } from "../../error/sim-logs-delivery.error.js";
import { SimLogsInvalidParameterException } from "../../error/sim-logs.error.js";
import type { SimLogsSubscriptionDestination } from "../sim-logs-subscription-destination.js";
import { assumeSimLogsSubscriptionRole } from "./sim-logs-subscription-role.js";
import type { SimLogsSubscriptionStreamArn } from "./sim-logs-subscription-stream-arn.js";

interface SimLogsStreamPermissionRequest {
  readonly simAws: SimAws;
  readonly scope: SimAwsAccountRegionContainer;
  readonly arn: SimLogsSubscriptionStreamArn;
  readonly destination: SimLogsSubscriptionDestination;
}

/**
 * The caller a record is put on a stream as, refusing a stream that is missing
 * and a role that may not write to it.
 *
 * Real CloudWatch Logs finds both out at `PutSubscriptionFilter` by sending the
 * stream a control message. Here the role's permission is evaluated and nothing
 * is written, so a test reads only the records its own log events produced. The
 * same questions are asked again on every delivery.
 */
export async function permittedSimLogsStreamCaller(
  request: SimLogsStreamPermissionRequest,
): Promise<SimAwsCaller> {
  const { simAws, scope, arn, destination } = request;
  const { roleArn, logGroupName } = destination;

  if (roleArn === undefined) {
    throw new SimLogsInvalidParameterException(
      `destinationArn for vendor ${arn.service} cannot be used without roleArn`,
    );
  }

  refuseMissingStream(scope, arn);

  const caller = await assumeSimLogsSubscriptionRole({
    simAws,
    accountRegionScope: scope.accountRegionScope,
    roleArn,
    logGroupName,
  });
  const action = `${arn.service}:PutRecord`;
  const decision = simScopeIamAuthZ(scope).authorize({
    action,
    resource: arn.value,
    caller,
  });

  if (decision.isDenied) {
    throw new SimLogsDeliveryNotPermitted(
      `Could not deliver to ${arn.value}. ${roleArn} is not allowed to ` +
        `${action} on it. Grant it in a policy on the role.`,
    );
  }

  return caller;
}

/**
 * Refuse a stream this Account and Region does not hold.
 */
function refuseMissingStream(
  scope: SimAwsAccountRegionContainer,
  arn: SimLogsSubscriptionStreamArn,
): void {
  const stream =
    arn.service === "kinesis"
      ? scope.kinesis().findStream(arn.streamName)
      : scope.firehose().findDeliveryStream(arn.streamName);

  if (stream === undefined) {
    throw new SimLogsInvalidParameterException(
      `Could not deliver to ${arn.value}. There is no such stream in this ` +
        `Account and Region.`,
    );
  }
}
