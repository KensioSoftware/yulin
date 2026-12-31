import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";

/**
 * What a simulated WAFv2 request carries besides its command input.
 */
export interface SimWafRequestOptions {
  /**
   * Who is making the request. An omitted caller is the Account root, as it is
   * everywhere else in the simulation.
   */
  readonly caller?: SimAwsCaller;

  /**
   * Whether a rule naming a set or a rule group this simulation does not have
   * is held as a rule that claims nothing. It is refused otherwise.
   *
   * AWS refuses it. CloudFormation asks for this, because a template can name
   * a resource that lives outside it, and one missing resource costs the rule
   * and leaves the rest of the stack deployed.
   */
  readonly holdsMissingReferences?: boolean | undefined;
}
