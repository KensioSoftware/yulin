import type { SimArn } from "../../../aws/arn.js";
import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * Minimal structural sim ECS ListServices command.
 */
export interface SimListServicesCommand {
  readonly input: SimListServicesCommandInput;
}

/**
 * Minimal structural sim ECS ListServices input.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ecs/command/ListServicesCommand/
 */
export interface SimListServicesCommandInput {
  readonly cluster?: string | undefined;
  readonly launchType?: string | undefined;
  readonly schedulingStrategy?: string | undefined;
  readonly maxResults?: number | undefined;
  readonly nextToken?: string | undefined;
}

/**
 * Minimal structural sim ECS ListServices output.
 */
export interface SimListServicesCommandOutput {
  readonly serviceArns?: readonly SimArn[] | undefined;
  readonly nextToken?: string | undefined;
  readonly $metadata: SimResponseMetadata;
}
