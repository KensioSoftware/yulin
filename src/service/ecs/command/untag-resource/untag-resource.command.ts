import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";

/**
 * Minimal structural sim ECS UntagResource command.
 */
export interface SimUntagResourceCommand {
  readonly input: SimUntagResourceCommandInput;
}

/**
 * Minimal structural sim ECS UntagResource input.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ecs/command/UntagResourceCommand/
 */
export interface SimUntagResourceCommandInput {
  readonly resourceArn?: string | undefined;
  readonly tagKeys?: readonly string[] | undefined;
}

/**
 * Minimal structural sim ECS UntagResource output.
 */
export interface SimUntagResourceCommandOutput {
  readonly $metadata: SimResponseMetadata;
}
