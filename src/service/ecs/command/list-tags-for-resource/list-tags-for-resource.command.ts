import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimEcsTag } from "../../task-definition/sim-ecs-task-definition-parts.js";

/**
 * Minimal structural sim ECS ListTagsForResource command.
 */
export interface SimListTagsForResourceCommand {
  readonly input: SimListTagsForResourceCommandInput;
}

/**
 * Minimal structural sim ECS ListTagsForResource input.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ecs/command/ListTagsForResourceCommand/
 */
export interface SimListTagsForResourceCommandInput {
  readonly resourceArn?: string | undefined;
}

/**
 * Minimal structural sim ECS ListTagsForResource output.
 */
export interface SimListTagsForResourceCommandOutput {
  readonly tags?: readonly SimEcsTag[] | undefined;
  readonly $metadata: SimResponseMetadata;
}
