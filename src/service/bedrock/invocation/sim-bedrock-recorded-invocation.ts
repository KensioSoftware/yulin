import type { SimBedrockServiceTierType } from "../command/sim-bedrock-service-tier.js";

/**
 * The operations that invoke a model.
 */
export type SimBedrockInvocationOperation =
  | "Converse"
  | "ConverseStream"
  | "InvokeModel"
  | "InvokeModelWithResponseStream";

/**
 * One model invocation simulated Bedrock has accepted.
 */
export interface SimBedrockRecordedInvocation {
  readonly operation: SimBedrockInvocationOperation;

  /** The model as the request named it. */
  readonly modelId: string;

  /** The tier the request asked for, undefined where it named none. */
  readonly serviceTier: SimBedrockServiceTierType | undefined;
}
