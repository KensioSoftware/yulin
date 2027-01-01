import type { SimAwsCaller } from "../aws/caller/sim-aws-caller.js";
import type { SimIamConditions } from "../iam/tag/sim-iam-tag-conditions.js";

/**
 * What a request to simulated Lambda carries beyond the command itself.
 */
export interface SimLambdaRequestOptions {
  readonly caller?: SimAwsCaller;

  /**
   * The condition values the request itself supplies to IAM, such as the
   * source a service invokes a function for.
   */
  readonly requestConditions?: SimIamConditions | undefined;
}
