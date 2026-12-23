import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import type { SimIamConditions } from "../../iam/tag/sim-iam-tag-conditions.js";

/**
 * What a Firehose request carries besides its command input.
 */
export interface SimFirehoseRequestOptions {
  /**
   * Who is making the request. An omitted caller is the Account root, as it is
   * everywhere else in the simulation.
   */
  readonly caller?: SimAwsCaller;

  /**
   * Condition values the request itself supplies, such as the tags it sets.
   * The commands fill this in.
   */
  readonly requestConditions?: SimIamConditions | undefined;
}
