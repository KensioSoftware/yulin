import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimCreateFunctionCommandInput } from "../create-function/create-function.command.js";
import type { SimCfFunctionSummary } from "./sim-cf-function-command.types.js";

/**
 * Minimal structural sim CloudFront UpdateFunction command.
 */
export interface SimUpdateFunctionCommand {
  readonly input: SimCreateFunctionCommandInput & {
    readonly IfMatch?: string | undefined;
  };
}

/**
 * Minimal structural sim CloudFront UpdateFunction output.
 */
export interface SimUpdateFunctionCommandOutput {
  readonly $metadata: SimResponseMetadata;
  readonly FunctionSummary: SimCfFunctionSummary;
  readonly ETag: string;
}

/**
 * Minimal structural sim CloudFront PublishFunction command.
 */
export interface SimPublishFunctionCommand {
  readonly input: {
    readonly Name?: string | undefined;
    readonly IfMatch?: string | undefined;
  };
}

/**
 * Minimal structural sim CloudFront PublishFunction output.
 */
export interface SimPublishFunctionCommandOutput {
  readonly $metadata: SimResponseMetadata;
  readonly FunctionSummary: SimCfFunctionSummary;
}
