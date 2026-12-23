import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";
import { SimFirehoseError } from "../error/sim-firehose.error.js";

/**
 * The narrow slice of simulated Lambda a record transformation needs.
 *
 * `SimLambda` structurally implements this interface.
 */
export interface SimFirehoseFunctions {
  invoke(
    command: { input: { FunctionName: string; Payload: Uint8Array } },
    options: { caller: SimAwsCaller },
  ): Promise<{
    FunctionError?: string | undefined;
    Payload?: Uint8Array | undefined;
  }>;
}

/**
 * The functions used when no simulated Lambda is wired up, such as for a
 * standalone SimFirehose constructed outside SimAws.
 *
 * Every invocation refuses, so records that needed transforming end up with the
 * failed ones and say why.
 */
export class SimFirehoseNoFunctions implements SimFirehoseFunctions {
  /**
   * Refuse to invoke a function, explaining how to reach one.
   */
  invoke(command: { input: { FunctionName: string } }): Promise<never> {
    return Promise.reject(
      new SimFirehoseError(
        `Cannot invoke ${command.input.FunctionName}: this SimFirehose has no ` +
          "simulated Lambda. Create the delivery stream through SimAws, or " +
          "construct SimFirehose with functions to invoke.",
      ),
    );
  }
}
