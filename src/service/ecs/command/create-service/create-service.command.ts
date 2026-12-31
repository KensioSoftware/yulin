import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimEcsLaunchSettingsType } from "../../launch/sim-ecs-launch-settings.type.js";
import type { SimEcsServiceTaggingType } from "../../service/sim-ecs-service-tagging.js";
import type { SimEcsTag } from "../../task-definition/sim-ecs-task-definition-parts.js";
import type {
  SimEcsServiceDetail,
  SimEcsServiceLoadBalancer,
} from "../../service/sim-ecs-service-detail.js";

/**
 * Minimal structural sim ECS CreateService command.
 */
export interface SimCreateServiceCommand {
  readonly input: SimCreateServiceCommandInput;
}

/**
 * Minimal structural sim ECS CreateService input.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ecs/command/CreateServiceCommand/
 */
export interface SimCreateServiceCommandInput
  extends SimEcsLaunchSettingsType, SimEcsServiceTaggingType {
  readonly cluster?: string | undefined;
  readonly serviceName?: string | undefined;
  readonly taskDefinition?: string | undefined;
  readonly desiredCount?: number | undefined;
  readonly schedulingStrategy?: string | undefined;
  readonly loadBalancers?: readonly SimEcsServiceLoadBalancer[] | undefined;
  readonly tags?: readonly SimEcsTag[] | undefined;
}

/**
 * Minimal structural sim ECS CreateService output.
 */
export interface SimCreateServiceCommandOutput {
  readonly service?: SimEcsServiceDetail | undefined;
  readonly $metadata: SimResponseMetadata;
}
