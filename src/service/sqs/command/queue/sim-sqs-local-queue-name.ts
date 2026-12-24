import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import {
  SimSqsInvalidAddress,
  SimSqsQueueDoesNotExist,
  SimSqsValidationException,
} from "../../error/sim-sqs.error.js";
import { SimSqsQueueUrl } from "../../queue/sim-sqs-queue-url.js";

/**
 * The operation an IAM action names, for a message about a missing request
 * input.
 */
function operationName(action: string): string {
  return action.replace("sqs:", "");
}

/**
 * The queue name a request has to carry.
 */
export function simSqsRequiredQueueName(
  action: string,
  name: string | undefined,
): string {
  if (name === undefined || name === "") {
    throw new SimSqsValidationException(
      `${operationName(action)} requires a QueueName`,
    );
  }

  return name;
}

/**
 * Read the queue name out of the URL a request carries.
 *
 * A URL naming another account or region reaches nothing, rather than having
 * its name read out and looked up locally. A queue URL is scoped, and treating
 * a foreign one as local would let a test pass while the real call crossed an
 * account boundary it has no permission for.
 */
export function simSqsLocalQueueName(
  action: string,
  queueUrl: string | undefined,
  { accountId, regionName }: SimAwsAccountRegionScope,
): string {
  if (queueUrl === undefined || queueUrl === "") {
    throw new SimSqsValidationException(
      `${operationName(action)} requires a QueueUrl`,
    );
  }

  const parts = SimSqsQueueUrl.parse(queueUrl);

  if (parts === undefined) {
    throw new SimSqsInvalidAddress(
      `The address ${queueUrl} is not valid for this endpoint: a queue URL ` +
        `is https://sqs.<region>.amazonaws.com/<account-id>/<queue-name>`,
    );
  }

  if (parts.accountId !== accountId || parts.regionName !== regionName) {
    throw new SimSqsQueueDoesNotExist(
      `The specified queue does not exist: ${queueUrl} names Account ` +
        `${parts.accountId} in ${parts.regionName}, and this simulated SQS ` +
        `is Account ${accountId} in ${regionName}`,
    );
  }

  return parts.name;
}
