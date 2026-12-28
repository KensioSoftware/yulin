/**
 * What a subscription filter says about where it delivers to.
 *
 * A `SimLogsSubscriptionFilter` is one of these. A destination is also checked
 * before there is a filter, so the parts are named on their own.
 */
export interface SimLogsSubscriptionDestination {
  readonly logGroupName: string;
  readonly destinationArn: string;

  /**
   * The role CloudWatch Logs assumes to write to a Kinesis or Firehose stream.
   * A Lambda function admits CloudWatch Logs with its own resource policy.
   */
  readonly roleArn: string | undefined;

  readonly distribution: SimLogsSubscriptionDistribution;
}

/**
 * How events are spread over the shards of a Kinesis stream.
 */
export type SimLogsSubscriptionDistribution = "Random" | "ByLogStream";
