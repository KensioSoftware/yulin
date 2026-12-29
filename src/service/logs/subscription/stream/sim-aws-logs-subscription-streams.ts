import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type {
  SimAwsAccountRegionContainer,
  SimAwsAccountRegionScope,
} from "../../../aws/sim-aws-account-region-scope.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import type { SimLogsSubscriptionDestination } from "../sim-logs-subscription-destination.js";
import {
  simLogsSubscriptionEventGzip,
  type SimLogsSubscriptionDelivery,
} from "../sim-logs-subscription-event.js";
import { putSimLogsStreamRecord } from "./sim-logs-stream-record.js";
import type { SimLogsSubscriptionStreamArn } from "./sim-logs-subscription-stream-arn.js";
import { permittedSimLogsStreamCaller } from "./sim-logs-stream-permission.js";

/** The longest partition key Kinesis takes. A log stream name may be longer. */
const maximumPartitionKeyLength = 256;

interface SimAwsLogsSubscriptionStreamsProperties {
  readonly simAws: SimAws;

  /** The Account and Region the subscribed log groups are in. */
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * The simulated Kinesis and Firehose streams a subscription filter delivers
 * to.
 *
 * Each batch of matched events is one record holding the gzipped document. A
 * Lambda destination gets the same bytes base64 encoded in a JSON payload, and
 * a stream gets them as they are.
 */
export class SimAwsLogsSubscriptionStreams {
  readonly #simAws: SimAws;
  readonly #accountRegionScope: SimAwsAccountRegionScope;

  constructor(properties: SimAwsLogsSubscriptionStreamsProperties) {
    this.#simAws = properties.simAws;
    this.#accountRegionScope = properties.accountRegionScope;
  }

  /**
   * Check the stream is there and the role may write to it.
   */
  async check(
    arn: SimLogsSubscriptionStreamArn,
    destination: SimLogsSubscriptionDestination,
  ): Promise<void> {
    await this.permitted(arn, destination);
  }

  /**
   * Put one record of matched events on the stream.
   */
  async deliver(
    arn: SimLogsSubscriptionStreamArn,
    destination: SimLogsSubscriptionDestination,
    delivery: SimLogsSubscriptionDelivery,
  ): Promise<void> {
    const caller = await this.permitted(arn, destination);

    await putSimLogsStreamRecord(this.scope(), arn, {
      data: simLogsSubscriptionEventGzip(delivery),
      partitionKey:
        destination.distribution === "Random"
          ? this.#simAws.random.next().toString()
          : delivery.logStreamName.slice(0, maximumPartitionKeyLength),
      caller,
    });
  }

  private async permitted(
    arn: SimLogsSubscriptionStreamArn,
    destination: SimLogsSubscriptionDestination,
  ): Promise<SimAwsCaller> {
    return await permittedSimLogsStreamCaller({
      simAws: this.#simAws,
      scope: this.scope(),
      arn,
      destination,
    });
  }

  private scope(): SimAwsAccountRegionContainer {
    const { accountId, regionName } = this.#accountRegionScope;

    return this.#simAws.accountRegionScope(accountId, regionName);
  }
}
