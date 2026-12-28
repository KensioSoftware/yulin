import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import type { SimAws } from "../../aws/sim-aws.js";
import { SimAwsLogsSubscriptionFunctions } from "./lambda/sim-aws-logs-subscription-functions.js";
import type { SimLogsSubscriptionDestination } from "./sim-logs-subscription-destination.js";
import type { SimLogsSubscriptionDestinations } from "./sim-logs-subscription-destinations.js";
import type { SimLogsSubscriptionDelivery } from "./sim-logs-subscription-event.js";
import { SimAwsLogsSubscriptionStreams } from "./stream/sim-aws-logs-subscription-streams.js";
import {
  simLogsSubscriptionStreamArn,
  type SimLogsSubscriptionStreamArn,
} from "./stream/sim-logs-subscription-stream-arn.js";

interface SimAwsLogsSubscriptionDestinationsProperties {
  readonly simAws: SimAws;

  /** The Account and Region the subscribed log groups are in. */
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * Everything in one simulated AWS a subscription filter delivers to.
 *
 * The destination ARN decides which. A Kinesis or Firehose stream goes to the
 * streams, and anything else to the functions, which refuse an ARN that is not
 * one of theirs.
 */
export class SimAwsLogsSubscriptionDestinations implements SimLogsSubscriptionDestinations {
  readonly #accountRegionScope: SimAwsAccountRegionScope;
  readonly #functions: SimAwsLogsSubscriptionFunctions;
  readonly #streams: SimAwsLogsSubscriptionStreams;

  constructor(properties: SimAwsLogsSubscriptionDestinationsProperties) {
    this.#accountRegionScope = properties.accountRegionScope;
    this.#functions = new SimAwsLogsSubscriptionFunctions(properties);
    this.#streams = new SimAwsLogsSubscriptionStreams(properties);
  }

  /**
   * Check a destination exists and admits CloudWatch Logs.
   */
  async check(destination: SimLogsSubscriptionDestination): Promise<void> {
    const stream = this.streamArn(destination);

    await (stream === undefined
      ? this.#functions.check(destination)
      : this.#streams.check(stream, destination));
  }

  /**
   * Deliver matched events to a destination.
   */
  async deliver(
    destination: SimLogsSubscriptionDestination,
    delivery: SimLogsSubscriptionDelivery,
  ): Promise<void> {
    const stream = this.streamArn(destination);

    await (stream === undefined
      ? this.#functions.deliver(destination, delivery)
      : this.#streams.deliver(stream, destination, delivery));
  }

  private streamArn(
    destination: SimLogsSubscriptionDestination,
  ): SimLogsSubscriptionStreamArn | undefined {
    return simLogsSubscriptionStreamArn(
      destination.destinationArn,
      this.#accountRegionScope,
    );
  }
}
