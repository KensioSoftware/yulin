import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import { parseSimLambdaFunctionArn } from "../../lambda/function/sim-lambda-function-arn-parts.js";
import {
  SimFirehoseInvalidArgumentException,
  SimFirehoseUnsimulatedFeature,
} from "../error/sim-firehose.error.js";
import type { SimFirehoseProcessorParameters } from "./sim-firehose-processor-parameters.js";

const bytesPerMegabyte = 1024 * 1024;

const millisecondsPerSecond = 1000;

/**
 * The function a destination's records go through before they are delivered.
 *
 * Firehose buffers records for the function separately from the records it has
 * ready to deliver, with a size and an interval of their own.
 */
export class SimFirehoseLambdaTransform {
  public readonly functionArn: string;
  public readonly retries: number;
  public readonly sizeInBytes: number;
  public readonly intervalInMilliseconds: number;

  /**
   * The Role the function is invoked as, where the processor names one. The
   * destination's own Role stands in otherwise.
   */
  public readonly roleArn: string | undefined;

  constructor(
    parameters: SimFirehoseProcessorParameters,
    scope: SimAwsAccountRegionScope,
  ) {
    this.functionArn = requireFunctionArn(parameters.text("LambdaArn"), scope);
    this.roleArn = parameters.text("RoleArn");
    this.retries = parameters.number("NumberOfRetries", {
      fallback: 3,
      minimum: 0,
      maximum: 300,
    });
    this.sizeInBytes =
      parameters.number("BufferSizeInMBs", {
        fallback: 1,
        minimum: 0.2,
        maximum: 3,
      }) * bytesPerMegabyte;
    this.intervalInMilliseconds =
      parameters.number("BufferIntervalInSeconds", {
        fallback: 60,
        minimum: 0,
        maximum: 900,
      }) * millisecondsPerSecond;
  }

  /**
   * Who invokes the function, for a destination delivering as a Role.
   */
  callerFor(destinationRoleArn: string): SimAwsCaller {
    return { kind: "arn", arn: this.roleArn ?? destinationRoleArn };
  }
}

/**
 * The function a processor names, which has to be one this scope can hold.
 */
function requireFunctionArn(
  value: string | undefined,
  scope: SimAwsAccountRegionScope,
): string {
  const parsed =
    value === undefined ? undefined : parseSimLambdaFunctionArn(value);

  if (value === undefined || parsed === undefined) {
    throw new SimFirehoseInvalidArgumentException(
      `The Lambda processor's LambdaArn ${value ?? "(missing)"} is not the ` +
        "ARN of a function",
    );
  }

  if (
    parsed.accountId !== scope.accountId ||
    parsed.regionName !== scope.regionName
  ) {
    throw new SimFirehoseUnsimulatedFeature(
      `Simulated Kinesis Data Firehose transforms records with functions in ` +
        `its own account and region, and the Lambda processor names ${value}`,
    );
  }

  return value;
}
