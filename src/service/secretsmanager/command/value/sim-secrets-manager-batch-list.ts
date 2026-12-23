import { SimSecretsManagerInvalidParameterException } from "../../error/sim-secrets-manager.error.js";
import type { SimSecretsManagerSecret } from "../../secret/sim-secrets-manager-secret.js";
import { simSecretsManagerSecretFilter } from "../secret/sim-secrets-manager-secret-filter.js";
import { SimSecretsManagerPage } from "../sim-secrets-manager-page.js";
import type { SimBatchGetSecretValueCommandInput } from "./value.command.js";

const mostSecretsInBatch = 20;

/**
 * The secrets a BatchGetSecretValue request lists by id.
 */
export function simSecretsManagerBatchList(
  secretIds: readonly string[],
  input: SimBatchGetSecretValueCommandInput,
): readonly string[] {
  if (input.MaxResults !== undefined) {
    throw new SimSecretsManagerInvalidParameterException(
      "MaxResults can only be used with Filters",
    );
  }

  if (secretIds.length === 0 || secretIds.length > mostSecretsInBatch) {
    throw new SimSecretsManagerInvalidParameterException(
      `SecretIdList takes between 1 and ${String(mostSecretsInBatch)} secrets`,
    );
  }

  return secretIds;
}

/**
 * A page of the secrets a BatchGetSecretValue request finds by filter.
 */
export function simSecretsManagerBatchPage(
  secrets: readonly SimSecretsManagerSecret[],
  input: SimBatchGetSecretValueCommandInput,
): SimSecretsManagerPage<SimSecretsManagerSecret> {
  const matches = simSecretsManagerSecretFilter(input.Filters);

  return new SimSecretsManagerPage(
    secrets.filter(
      (secret) => !secret.isScheduledForDeletion && matches(secret),
    ),
    input,
    mostSecretsInBatch,
  );
}
