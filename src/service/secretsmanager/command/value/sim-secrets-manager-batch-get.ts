import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import { SimSecretsManagerInvalidParameterException } from "../../error/sim-secrets-manager.error.js";
import type { SimSecretsManagerCommandOptions } from "../sim-secrets-manager-command-options.js";
import type { SimSecretsManagerSecretAccess } from "../sim-secrets-manager-requested-secret.js";
import {
  simSecretsManagerBatchList,
  simSecretsManagerBatchPage,
} from "./sim-secrets-manager-batch-list.js";
import { simSecretsManagerBatchError } from "./sim-secrets-manager-batch-error.js";
import type { SimSecretsManagerValueReader } from "./sim-secrets-manager-value-reader.js";
import type {
  SimBatchGetSecretValueCommand,
  SimBatchGetSecretValueCommandInput,
  SimBatchGetSecretValueCommandOutput,
  SimSecretsManagerBatchError,
  SimSecretsManagerSecretValueEntry,
} from "./value.command.js";

interface SimSecretsManagerBatchGetProperties extends SimSecretsManagerSecretAccess {
  readonly reader: SimSecretsManagerValueReader;
}

interface SimSecretsManagerBatch {
  readonly secretIds: readonly string[];
  readonly nextToken?: string | undefined;
}

/**
 * The BatchGetSecretValue command.
 *
 * The caller needs `secretsmanager:BatchGetSecretValue` for the batch and
 * `secretsmanager:GetSecretValue` for each secret in it. A secret that cannot
 * be read is reported in Errors, and the rest of the batch is still answered.
 */
export class SimSecretsManagerBatchGet {
  private readonly access: SimSecretsManagerSecretAccess;
  private readonly reader: SimSecretsManagerValueReader;

  constructor(properties: SimSecretsManagerBatchGetProperties) {
    this.access = properties;
    this.reader = properties.reader;
  }

  /**
   * Read the current value of up to twenty secrets.
   */
  async handle(
    command: SimBatchGetSecretValueCommand,
    options?: SimSecretsManagerCommandOptions,
  ): Promise<SimBatchGetSecretValueCommandOutput> {
    const caller = options?.caller;

    this.access.authorizer.authorizeAny(
      "secretsmanager:BatchGetSecretValue",
      caller,
    );

    const batch = this.batch(command.input, caller);
    const values: SimSecretsManagerSecretValueEntry[] = [];
    const errors: SimSecretsManagerBatchError[] = [];

    for (const secretId of batch.secretIds) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- the values come back in the order they were asked for
        values.push(await this.reader.read({ SecretId: secretId }, caller));
      } catch (error) {
        errors.push(simSecretsManagerBatchError(secretId, error));
      }
    }

    return {
      $metadata: {},
      SecretValues: values,
      Errors: errors,
      NextToken: batch.nextToken,
    };
  }

  private batch(
    input: SimBatchGetSecretValueCommandInput,
    caller: SimAwsCaller | undefined,
  ): SimSecretsManagerBatch {
    const { SecretIdList: secretIds, Filters: filters } = input;

    if ((secretIds === undefined) === (filters === undefined)) {
      throw new SimSecretsManagerInvalidParameterException(
        "BatchGetSecretValue takes either SecretIdList or Filters, and not both",
      );
    }

    if (secretIds !== undefined) {
      return { secretIds: simSecretsManagerBatchList(secretIds, input) };
    }

    // Finding secrets by filter is a listing, and needs that permission too.
    const { authorizer, secrets } = this.access;
    authorizer.authorizeAny("secretsmanager:ListSecrets", caller);

    const page = simSecretsManagerBatchPage(secrets.all, input);

    return {
      secretIds: page.items.map((secret) => secret.arn.value),
      nextToken: page.nextToken,
    };
  }
}
