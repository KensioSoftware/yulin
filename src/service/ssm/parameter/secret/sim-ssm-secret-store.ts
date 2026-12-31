import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";

/**
 * A secret's value, as Secrets Manager reports it.
 */
export interface SimSsmSecretValue {
  readonly ARN?: string | undefined;
  readonly Name?: string | undefined;
  readonly VersionId?: string | undefined;
  readonly SecretString?: string | undefined;
  readonly VersionStages?: readonly string[] | undefined;
  readonly CreatedDate?: Date | undefined;
}

/**
 * The narrow slice of simulated Secrets Manager that a secret reference needs.
 *
 * SimSecretsManager structurally implements this interface.
 */
export interface SimSsmSecretStore {
  getSecretValue(
    command: {
      input: {
        SecretId?: string | undefined;
        VersionId?: string | undefined;
        VersionStage?: string | undefined;
      };
    },
    options?: { readonly caller?: SimAwsCaller | undefined },
  ): Promise<SimSsmSecretValue>;
}
