import { makeSimAwsAccountRootPrincipal } from "../../aws/caller/sim-aws-account-root-principal.js";
import type {
  SimAwsCaller,
  SimAwsDefaultCaller,
} from "../../aws/caller/sim-aws-caller.js";
import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import type { SimAwsAccountId } from "../../aws/sim-aws-account.js";
import type { SimAws } from "../../aws/sim-aws.js";
import type {
  SimSecretsManagerSecretOwner,
  SimSecretsManagerSecretOwners,
} from "./sim-secrets-manager-secret-owners.js";

const secretArnPattern =
  /^arn:aws:secretsmanager:(?<regionName>[^:]+):(?<accountId>\d{12}):secret:[^:]+$/u;

interface SimAwsSecretsManagerSecretOwnersProperties {
  readonly simAws: SimAws;
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly defaultCaller?: SimAwsDefaultCaller | undefined;
}

function secretIdOf(command: object): string | undefined {
  const { input } = command as { input?: { SecretId?: unknown } };

  return typeof input?.SecretId === "string" ? input.SecretId : undefined;
}

/**
 * The Accounts of one simulated AWS instance, as owners of the secrets a
 * Command names by ARN.
 *
 * An ARN naming another Region is left to the caller's own Secrets Manager,
 * which has no such secret. A real request goes to one Region's endpoint, and
 * that endpoint holds only its own Region's secrets.
 */
export class SimAwsSecretsManagerSecretOwners implements SimSecretsManagerSecretOwners {
  private readonly simAws: SimAws;
  private readonly scope: SimAwsAccountRegionScope;
  private readonly defaultCaller: SimAwsDefaultCaller | undefined;

  constructor(properties: SimAwsSecretsManagerSecretOwnersProperties) {
    this.simAws = properties.simAws;
    this.scope = properties.accountRegionScope;
    this.defaultCaller = properties.defaultCaller;
  }

  /**
   * The Account another Account's secret ARN names.
   *
   * The owner would take a request with no caller to come from its own Account.
   * One with no caller here is therefore sent on as this Account's root, or as
   * the simulation's default caller.
   */
  ownerFor(
    command: object,
    caller: SimAwsCaller | undefined,
  ): SimSecretsManagerSecretOwner | undefined {
    const named = secretArnPattern.exec(secretIdOf(command) ?? "")?.groups;
    const accountId = named?.["accountId"];

    if (
      accountId === undefined ||
      accountId === this.scope.accountId ||
      named?.["regionName"] !== this.scope.regionName
    ) {
      return undefined;
    }

    return {
      secretsManager: this.simAws
        .accountRegionScope(accountId as SimAwsAccountId, this.scope.regionName)
        .secretsManager(),
      caller:
        caller ??
        this.defaultCaller ??
        makeSimAwsAccountRootPrincipal(this.scope.accountId),
    };
  }
}
