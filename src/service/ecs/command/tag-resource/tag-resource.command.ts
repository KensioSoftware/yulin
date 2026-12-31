import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimEcsTag } from "../../task-definition/sim-ecs-task-definition-parts.js";

/**
 * Minimal structural sim ECS TagResource command.
 */
export interface SimTagResourceCommand {
  readonly input: SimTagResourceCommandInput;
}

/**
 * Minimal structural sim ECS TagResource input.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ecs/command/TagResourceCommand/
 */
export interface SimTagResourceCommandInput {
  readonly resourceArn?: string | undefined;
  readonly tags?: readonly SimEcsTag[] | undefined;
}

/**
 * Minimal structural sim ECS TagResource output.
 */
export interface SimTagResourceCommandOutput {
  readonly $metadata: SimResponseMetadata;
}
