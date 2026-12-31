import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type {
  SimElbV2AttributeInput,
  SimElbV2AttributeView,
} from "../../attribute/sim-elbv2-attribute-set.js";

/**
 * Minimal structural sim ELBv2 DescribeTargetGroupAttributes command.
 */
export interface SimDescribeTargetGroupAttributesCommand {
  readonly input: SimDescribeTargetGroupAttributesCommandInput;
}

/**
 * Minimal structural sim ELBv2 DescribeTargetGroupAttributes input.
 */
export interface SimDescribeTargetGroupAttributesCommandInput {
  readonly TargetGroupArn?: string | undefined;
}

/**
 * Minimal structural sim ELBv2 DescribeTargetGroupAttributes output.
 */
export interface SimDescribeTargetGroupAttributesCommandOutput {
  readonly Attributes?: readonly SimElbV2AttributeView[] | undefined;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Minimal structural sim ELBv2 ModifyTargetGroupAttributes command.
 */
export interface SimModifyTargetGroupAttributesCommand {
  readonly input: SimModifyTargetGroupAttributesCommandInput;
}

/**
 * Minimal structural sim ELBv2 ModifyTargetGroupAttributes input.
 */
export interface SimModifyTargetGroupAttributesCommandInput {
  readonly TargetGroupArn?: string | undefined;
  readonly Attributes?: readonly SimElbV2AttributeInput[] | undefined;
}

/**
 * Minimal structural sim ELBv2 ModifyTargetGroupAttributes output.
 */
export interface SimModifyTargetGroupAttributesCommandOutput {
  readonly Attributes?: readonly SimElbV2AttributeView[] | undefined;
  readonly $metadata: SimResponseMetadata;
}
