import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimSecretsManagerSecret } from "../../secret/sim-secrets-manager-secret.js";
import type { SimSecretsManagerSecretStore } from "../../secret/sim-secrets-manager-secret-store.js";
import type { SimSecretsManagerAuthorizer } from "../authorize/sim-secrets-manager-authorizer.js";
import { SimSecretsManagerSecretDetail } from "./sim-secrets-manager-secret-detail.js";
import { simSecretsManagerSecretFilter } from "./sim-secrets-manager-secret-filter.js";
import { simSecretsManagerSecretsInOrder } from "./sim-secrets-manager-secret-order.js";
import { SimSecretsManagerPage } from "../sim-secrets-manager-page.js";
import type {
  SimListSecretsCommand,
  SimListSecretsCommandInput,
  SimListSecretsCommandOutput,
} from "./secret.command.js";

interface SimSecretsManagerListSecretsProperties {
  readonly secrets: SimSecretsManagerSecretStore;
  readonly authorizer: SimSecretsManagerAuthorizer;
}

interface SimSecretsManagerListSecretsOptions {
  readonly caller?: SimAwsCaller;
}

/**
 * The ListSecrets command.
 *
 * Real Secrets Manager gives this action no resource-level permissions. It
 * authorizes against `*`, and a caller allowed to list sees secrets it cannot
 * read.
 *
 * Secrets scheduled for deletion are left out unless asked for, as real
 * Secrets Manager leaves them out.
 */
export class SimSecretsManagerListSecrets {
  private readonly secrets: SimSecretsManagerSecretStore;
  private readonly authorizer: SimSecretsManagerAuthorizer;
  private readonly detail = new SimSecretsManagerSecretDetail();

  constructor(properties: SimSecretsManagerListSecretsProperties) {
    this.secrets = properties.secrets;
    this.authorizer = properties.authorizer;
  }

  /**
   * List the secrets in this scope.
   */
  handle(
    command: SimListSecretsCommand,
    options?: SimSecretsManagerListSecretsOptions,
  ): SimListSecretsCommandOutput {
    const input = command.input ?? {};

    this.authorizer.authorizeAny("secretsmanager:ListSecrets", options?.caller);

    const page = new SimSecretsManagerPage(this.listedSecrets(input), input);

    return {
      $metadata: {},
      SecretList: page.items.map((secret) => this.detail.listEntry(secret)),
      NextToken: page.nextToken,
    };
  }

  private listedSecrets(
    input: SimListSecretsCommandInput,
  ): readonly SimSecretsManagerSecret[] {
    const matches = simSecretsManagerSecretFilter(input.Filters);

    return simSecretsManagerSecretsInOrder(
      this.secrets.all.filter(
        (secret) =>
          (input.IncludePlannedDeletion === true ||
            !secret.isScheduledForDeletion) &&
          matches(secret),
      ),
      input,
    );
  }
}
