import type { SimAwsAccountId } from "../../../aws/sim-aws-account-id.js";
import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import type { AwsRegionName } from "../../../aws/sim-aws-region.js";
import { parseSimLambdaFunctionArn } from "../../../lambda/function/sim-lambda-function-arn-parts.js";
import { SimLogsUnsupportedOperationException } from "../../error/sim-logs.error.js";
import { refuseForeignSimLogsDestination } from "../sim-logs-subscription-destination-arn.js";

interface SimLogsSubscriptionFunctionArnProperties {
  readonly value: string;
  readonly regionName: AwsRegionName;
  readonly accountId: SimAwsAccountId;
  readonly functionName: string;
  readonly qualifier: string | undefined;
}

/**
 * The Lambda function ARN a subscription filter's destination names.
 *
 * The Region and the Account are read out alongside the name so that a
 * delivery resolves the function in the scope its ARN gives.
 */
export class SimLogsSubscriptionFunctionArn {
  readonly value: string;
  readonly regionName: AwsRegionName;
  readonly accountId: SimAwsAccountId;
  readonly functionName: string;

  /**
   * The version or alias the destination qualified the function with, if it
   * named one.
   *
   * A filter whose destination is `orders:live` delivers to the version the
   * alias points at, so the qualifier is held here and resolved when the
   * filter is put and again on every delivery.
   */
  readonly qualifier: string | undefined;

  private constructor(properties: SimLogsSubscriptionFunctionArnProperties) {
    this.value = properties.value;
    this.regionName = properties.regionName;
    this.accountId = properties.accountId;
    this.functionName = properties.functionName;
    this.qualifier = properties.qualifier;
  }

  /**
   * Read a destination ARN, refusing one no simulated function is behind.
   *
   * A Kinesis or Firehose stream has been taken before this is asked. What is
   * left is a function or a destination with no simulation behind it, such as
   * a logical destination or an OpenTelemetry endpoint.
   */
  static parse(
    destinationArn: string,
    scope: SimAwsAccountRegionScope,
  ): SimLogsSubscriptionFunctionArn {
    const parts = parseSimLambdaFunctionArn(destinationArn);

    if (parts === undefined) {
      throw new SimLogsUnsupportedOperationException(
        `${destinationArn} is not a destination simulated CloudWatch Logs ` +
          `delivers to. Only a Lambda function, a Kinesis stream and a ` +
          `Firehose stream are.`,
      );
    }

    refuseForeignSimLogsDestination(destinationArn, parts, scope);

    return new SimLogsSubscriptionFunctionArn({
      value: destinationArn,
      regionName: parts.regionName,
      accountId: parts.accountId,
      functionName: parts.functionName,
      qualifier: parts.qualifier,
    });
  }
}
