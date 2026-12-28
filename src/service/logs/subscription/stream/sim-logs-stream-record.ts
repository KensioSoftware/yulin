import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimAwsAccountRegionContainer } from "../../../aws/sim-aws-account-region-scope.js";
import type { SimLogsSubscriptionStreamArn } from "./sim-logs-subscription-stream-arn.js";

/**
 * One record a subscription filter puts on a stream.
 */
export interface SimLogsStreamRecord {
  readonly data: Buffer;

  /** Which shard a Kinesis stream puts it on. Firehose has no shards. */
  readonly partitionKey: string;

  readonly caller: SimAwsCaller;
}

/**
 * Put a record on the stream a subscription filter's destination names.
 */
export async function putSimLogsStreamRecord(
  scope: SimAwsAccountRegionContainer,
  { service, streamName }: SimLogsSubscriptionStreamArn,
  { data, partitionKey, caller }: SimLogsStreamRecord,
): Promise<void> {
  if (service === "firehose") {
    await scope.firehose().putRecord(
      {
        input: { DeliveryStreamName: streamName, Record: { Data: data } },
      },
      { caller },
    );

    return;
  }

  await scope.kinesis().putRecord(
    {
      input: { StreamName: streamName, Data: data, PartitionKey: partitionKey },
    },
    { caller },
  );
}
