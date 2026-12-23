import type { BackgroundScheduler } from "../../../util/background/background.js";
import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import type { SimIamInterServiceAuthZ } from "../../iam/authorize/sim-iam-inter-service-auth-z.js";
import type { SimSecretsManagerRotationFunctions } from "../rotation/sim-secrets-manager-rotation-functions.js";
import { SimSecretsManagerRotationTimer } from "../rotation/sim-secrets-manager-rotation-timer.js";
import { SimSecretsManagerRotator } from "../rotation/sim-secrets-manager-rotator.js";
import type { SimSecretsManagerKmsCrypto } from "../secret/sim-secrets-manager-kms-crypto.js";
import { simSecretsManagerTagConditionIam } from "../secret/sim-secrets-manager-resource-tags.js";
import { SimSecretsManagerSecretExpiry } from "../secret/sim-secrets-manager-secret-expiry.js";
import { SimSecretsManagerSecretFactory } from "../secret/sim-secrets-manager-secret-factory.js";
import type { SimSecretsManagerSecretStore } from "../secret/sim-secrets-manager-secret-store.js";
import { SimSecretsManagerValueEncryption } from "../secret/sim-secrets-manager-value-encryption.js";
import { SimSecretsManagerVersionWriter } from "../secret/sim-secrets-manager-version-writer.js";
import { SimSecretsManagerAuthorizer } from "./authorize/sim-secrets-manager-authorizer.js";
import { SimSecretsManagerPolicyCommands } from "./policy/sim-secrets-manager-policy-commands.js";
import { SimSecretsManagerRandomPassword } from "./random/sim-secrets-manager-random-password.js";
import { SimSecretsManagerRotationCommands } from "./rotation/sim-secrets-manager-rotation-commands.js";
import { SimSecretsManagerLifecycleCommands } from "./secret/sim-secrets-manager-lifecycle-commands.js";
import { SimSecretsManagerListSecrets } from "./secret/sim-secrets-manager-list-secrets.js";
import { SimSecretsManagerSecretCommands } from "./secret/sim-secrets-manager-secret-commands.js";
import { SimSecretsManagerUpdateSecret } from "./secret/sim-secrets-manager-update-secret.js";
import { SimSecretsManagerTagCommands } from "./tag/sim-secrets-manager-tag-commands.js";
import { SimSecretsManagerBatchGet } from "./value/sim-secrets-manager-batch-get.js";
import { SimSecretsManagerValueCommands } from "./value/sim-secrets-manager-value-commands.js";
import { SimSecretsManagerValueReader } from "./value/sim-secrets-manager-value-reader.js";
import { SimSecretsManagerVersionCommands } from "./version/sim-secrets-manager-version-commands.js";

interface SimSecretsManagerCommandHandlersProperties {
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly secrets: SimSecretsManagerSecretStore;
  readonly iam: SimIamInterServiceAuthZ;
  readonly kms: SimSecretsManagerKmsCrypto;
  readonly background: BackgroundScheduler;
  readonly rotationFunctions: SimSecretsManagerRotationFunctions;
}

/**
 * Every command handler of one simulated Secrets Manager, wired to the
 * collaborators they share.
 */
export class SimSecretsManagerCommandHandlers {
  public readonly secret: SimSecretsManagerSecretCommands;
  public readonly update: SimSecretsManagerUpdateSecret;
  public readonly lifecycle: SimSecretsManagerLifecycleCommands;
  public readonly list: SimSecretsManagerListSecrets;
  public readonly value: SimSecretsManagerValueCommands;
  public readonly batch: SimSecretsManagerBatchGet;
  public readonly version: SimSecretsManagerVersionCommands;
  public readonly tag: SimSecretsManagerTagCommands;
  public readonly policy: SimSecretsManagerPolicyCommands;
  public readonly rotation: SimSecretsManagerRotationCommands;
  public readonly password: SimSecretsManagerRandomPassword;

  constructor(properties: SimSecretsManagerCommandHandlersProperties) {
    const { accountRegionScope, secrets, background } = properties;
    const authorizer = new SimSecretsManagerAuthorizer({
      iam: simSecretsManagerTagConditionIam(properties.iam, secrets),
    });
    const encryption = new SimSecretsManagerValueEncryption(properties);
    const rotator = new SimSecretsManagerRotator({
      accountRegionScope,
      background,
      functions: properties.rotationFunctions,
    });
    const timer = new SimSecretsManagerRotationTimer({
      secrets,
      rotator,
      background,
    });

    const shared = {
      secrets,
      authorizer,
      rotator,
      timer,
      clock: background,
      versionWriter: new SimSecretsManagerVersionWriter({
        clock: background,
        encryption,
        changes: timer,
      }),
      reader: new SimSecretsManagerValueReader({
        secrets,
        authorizer,
        encryption,
        clock: background,
      }),
    };

    this.secret = new SimSecretsManagerSecretCommands({
      ...shared,
      secretFactory: new SimSecretsManagerSecretFactory({
        accountRegionScope,
        clock: background,
      }),
    });
    this.lifecycle = new SimSecretsManagerLifecycleCommands({
      ...shared,
      expiry: new SimSecretsManagerSecretExpiry({ secrets, background }),
    });
    this.update = new SimSecretsManagerUpdateSecret(shared);
    this.list = new SimSecretsManagerListSecrets(shared);
    this.value = new SimSecretsManagerValueCommands(shared);
    this.batch = new SimSecretsManagerBatchGet(shared);
    this.version = new SimSecretsManagerVersionCommands(shared);
    this.tag = new SimSecretsManagerTagCommands(shared);
    this.policy = new SimSecretsManagerPolicyCommands(shared);
    this.rotation = new SimSecretsManagerRotationCommands(shared);
    this.password = new SimSecretsManagerRandomPassword(authorizer);
  }
}
