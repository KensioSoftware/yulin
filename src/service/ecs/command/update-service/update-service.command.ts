import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimEcsLaunchSettingsType } from "../../launch/sim-ecs-launch-settings.type.js";
import type { SimEcsServiceTaggingType } from "../../service/sim-ecs-service-tagging.js";
import type { SimEcsServiceDetail } from "../../service/sim-ecs-service-detail.js";

/**
 * Minimal structural sim ECS UpdateService command.
 */
export interface SimUpdateServiceCommand {
  readonly input: SimUpdateServiceCommandInput;
}

/**
 * Minimal structural sim ECS UpdateService input.
 *
 * https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/ecs/command/UpdateServiceCommand/
 */
export interface SimUpdateServiceCommandInput
  extends
    Omit<SimEcsLaunchSettingsType, "launchType">,
    SimEcsServiceTaggingType {
  readonly cluster?: string | undefined;
  readonly service?: string | undefined;
  readonly taskDefinition?: string | undefined;
  readonly desiredCount?: number | undefined;
  readonly forceNewDeployment?: boolean | undefined;
}

/**
 * Minimal structural sim ECS UpdateService output.
 */
export interface SimUpdateServiceCommandOutput {
  readonly service?: SimEcsServiceDetail | undefined;
  readonly $metadata: SimResponseMetadata;
}
