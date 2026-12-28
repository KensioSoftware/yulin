import type { SimAwsAccountId } from "../../../aws/sim-aws-account-id.js";
import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import { refuseForeignSimLogsDestination } from "../sim-logs-subscription-destination-arn.js";

/**
 * The two kinds of stream a subscription filter delivers to.
 */
export type SimLogsSubscriptionStreamService = "kinesis" | "firehose";

/**
 * The stream a subscription filter's destination ARN names.
 */
export interface SimLogsSubscriptionStreamArn {
  readonly value: string;
  readonly service: SimLogsSubscriptionStreamService;
  readonly accountId: SimAwsAccountId;
  readonly streamName: string;
}

const streamArn =
  /^arn:aws:(?<service>kinesis|firehose):(?<regionName>[\w-]+):(?<accountId>\d+):(?<resourceType>stream|deliverystream)\/(?<streamName>[\w.-]+)$/u;

/**
 * Read a Kinesis or Firehose stream ARN, or nothing for any other destination.
 *
 * A stream in another Account or Region is refused, as a function is.
 */
export function simLogsSubscriptionStreamArn(
  destinationArn: string,
  scope: SimAwsAccountRegionScope,
): SimLogsSubscriptionStreamArn | undefined {
  const parts = streamArn.exec(destinationArn)?.groups;

  if (parts === undefined) {
    return undefined;
  }

  const { regionName = "", accountId = "", streamName = "" } = parts;
  const service = parts["resourceType"] === "stream" ? "kinesis" : "firehose";

  if (service !== parts["service"]) {
    return undefined;
  }

  refuseForeignSimLogsDestination(
    destinationArn,
    { accountId, regionName },
    scope,
  );

  return {
    value: destinationArn,
    service,
    accountId: scope.accountId,
    streamName,
  };
}
