import type { SimSnsRequestOptions } from "../sim-sns-request-options.js";
import type { SimSubscribeCommandInput } from "../subscription/subscription.command.js";

/**
 * The condition key carrying what a Subscribe request asks to deliver to.
 */
export const simSnsEndpointConditionKey = "sns:Endpoint";

/**
 * The condition key carrying the protocol a Subscribe request names.
 */
export const simSnsProtocolConditionKey = "sns:Protocol";

/**
 * A Subscribe request's options, telling IAM the endpoint and the protocol it
 * asks for.
 */
export function simSnsSubscribeOptions(
  input: SimSubscribeCommandInput,
  options: SimSnsRequestOptions | undefined,
): SimSnsRequestOptions {
  return {
    ...options,
    requestConditions: {
      ...options?.requestConditions,
      ...(input.Endpoint !== undefined && {
        [simSnsEndpointConditionKey]: input.Endpoint,
      }),
      ...(input.Protocol !== undefined && {
        [simSnsProtocolConditionKey]: input.Protocol,
      }),
    },
  };
}
