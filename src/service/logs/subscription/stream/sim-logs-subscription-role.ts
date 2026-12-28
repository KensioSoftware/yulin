import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import {
  assumeSimServiceRole,
  type SimServiceRoleRefusals,
} from "../../../sts/service-role/sim-service-role.js";
import { simServiceRoleTarget } from "../../../sts/service-role/sim-service-role-target.js";
import { SimLogsDeliveryNotPermitted } from "../../error/sim-logs-delivery.error.js";
import { simLogsLogGroupWildcardArn } from "../../group/sim-logs-arn.js";

/**
 * The service principal a subscription filter's role trusts.
 */
export const simLogsRoleServicePrincipal = "logs.amazonaws.com";

const sessionName = "CloudWatchLogs";

const refusals: SimServiceRoleRefusals = {
  missingRole: (target) =>
    new SimLogsDeliveryNotPermitted(
      `${target.roleArn} is not a simulated IAM role, so CloudWatch Logs ` +
        `could not assume it to reach the destination.`,
    ),
  untrustedRole: (target, servicePrincipal) =>
    new SimLogsDeliveryNotPermitted(
      `CloudWatch Logs could not assume ${target.roleArn}. Its trust policy ` +
        `does not allow ${servicePrincipal} to. Add it to the role's ` +
        `AssumeRolePolicyDocument.`,
    ),
};

interface SimLogsSubscriptionRoleRequest {
  readonly simAws: SimAws;
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly roleArn: string;
  readonly logGroupName: string;
}

/**
 * Assume the role a subscription filter names, and answer with the caller it
 * makes.
 *
 * AWS documents `logs.amazonaws.com` in the trust policy. CDK has also written
 * the regional `logs.<region>.amazonaws.com`, so a role trusting either is
 * assumed. The log group is the `aws:SourceArn`, and it matches the
 * `arn:aws:logs:<region>:<account-id>:*` condition the user guide gives.
 */
export async function assumeSimLogsSubscriptionRole(
  request: SimLogsSubscriptionRoleRequest,
): Promise<SimAwsCaller> {
  const { simAws, accountRegionScope, roleArn, logGroupName } = request;
  const { accountId, regionName } = accountRegionScope;
  const target = simServiceRoleTarget(roleArn);
  const assumption = {
    target,
    sessionName,
    scope: simAws.accountRegionScope(target.accountId, regionName),
    source: {
      arn: simLogsLogGroupWildcardArn(accountRegionScope, logGroupName),
      accountId,
    },
    refusals,
  };

  try {
    return await assumeSimServiceRole({
      ...assumption,
      servicePrincipal: `logs.${regionName}.amazonaws.com`,
    });
  } catch {
    return await assumeSimServiceRole({
      ...assumption,
      servicePrincipal: simLogsRoleServicePrincipal,
    });
  }
}
