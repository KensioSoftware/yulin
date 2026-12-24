import type { SimAwsAccountId } from "../../aws/sim-aws-account-id.js";
import type { AwsRegionName } from "../../aws/sim-aws-region.js";
import { sqsQueueUrl } from "../../sqs/queue/sim-sqs-queue-arn.js";
import { SimSnsInvalidParameterException } from "../error/sim-sns.error.js";

/**
 * The number of colon separated parts in a queue ARN.
 *
 * A queue ARN has no resource type separator, so the queue name is the sixth
 * and last part, the same shape a topic ARN has.
 */
const queueArnParts = 6;

interface SimSnsQueueEndpointArnProperties {
  readonly value: string;
  readonly regionName: AwsRegionName;
  readonly accountId: SimAwsAccountId;
  readonly queueName: string;
}

/**
 * The SQS queue ARN a subscription's endpoint names.
 *
 * All three of the Region, the Account and the name are read out, because a
 * delivery resolves the queue in the scope the ARN gives rather than in the
 * topic's. Real SNS delivers to a queue in another Region, so this does too.
 */
export class SimSnsQueueEndpointArn {
  public readonly value: string;
  public readonly regionName: AwsRegionName;
  public readonly accountId: SimAwsAccountId;
  public readonly queueName: string;

  private constructor(properties: SimSnsQueueEndpointArnProperties) {
    this.value = properties.value;
    this.regionName = properties.regionName;
    this.accountId = properties.accountId;
    this.queueName = properties.queueName;
  }

  /**
   * Read a queue ARN, refusing anything a queue could not be reached by.
   *
   * `parameter` is the part of the request the ARN came from, for the refusal
   * to name.
   */
  static parse(
    endpoint: string,
    parameter = "Endpoint",
  ): SimSnsQueueEndpointArn {
    const parts = endpoint.split(":");
    const [prefix, partition, service, regionName, accountId, queueName] =
      parts;

    if (
      prefix !== "arn" ||
      partition !== "aws" ||
      service !== "sqs" ||
      regionName === undefined ||
      regionName === "" ||
      accountId === undefined ||
      accountId === "" ||
      queueName === undefined ||
      queueName === "" ||
      parts.length !== queueArnParts
    ) {
      throw new SimSnsInvalidParameterException(
        `Invalid parameter: ${parameter} Reason: ${endpoint} is not an SQS queue ` +
          `ARN, which is arn:aws:sqs:<region>:<account-id>:<queue-name>`,
      );
    }

    return new this({
      value: endpoint,
      // The Region and the Account come out of an ARN as plain strings. They
      // are the branded types everywhere else, and an ARN naming a scope the
      // simulation has never seen resolves to an empty one rather than being
      // refused here, the same as any other ARN a request carries.
      regionName: regionName as AwsRegionName,
      accountId: accountId as SimAwsAccountId,
      queueName,
    });
  }

  /**
   * The URL an SQS request names this queue by.
   */
  get queueUrl(): string {
    return sqsQueueUrl({
      regionName: this.regionName,
      accountId: this.accountId,
      name: this.queueName,
    });
  }
}
