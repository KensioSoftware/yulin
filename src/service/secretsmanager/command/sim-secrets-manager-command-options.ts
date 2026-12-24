import type { SimAwsCaller } from "../../aws/caller/sim-aws-caller.js";

/**
 * What a command is handled with besides its input.
 */
export interface SimSecretsManagerCommandOptions {
  readonly caller?: SimAwsCaller;
}
