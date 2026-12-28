import {
  type BackgroundScheduler,
  BackgroundTasks,
} from "../../util/background/background.js";
import type { SimAwsAccountRegionScope } from "../aws/sim-aws-account-region-scope.js";
import { simAwsAccountRegionScopeFactory } from "../aws/sim-aws-account-region-scope.factory.js";
import type { SimIamInterServiceAuthZ } from "../iam/authorize/sim-iam-inter-service-auth-z.js";
import { simIamInRegion } from "../iam/authorize/sim-iam-region-auth-z.js";
import { SimKmsAliasCommands } from "./command/alias/sim-kms-alias-commands.js";
import { SimKmsListAliases } from "./command/alias/sim-kms-list-aliases.js";
import { SimKmsAuthorizer } from "./command/authorize/sim-kms-authorizer.js";
import { SimKmsCryptoCommands } from "./command/crypto/sim-kms-crypto-commands.js";
import { SimKmsGenerateDataKey } from "./command/crypto/sim-kms-generate-data-key.js";
import { SimKmsReEncrypt } from "./command/crypto/sim-kms-re-encrypt.js";
import { SimKmsKeyCommands } from "./command/key/sim-kms-key-commands.js";
import { SimKmsKeyLifecycleCommands } from "./command/key/sim-kms-key-lifecycle-commands.js";
import { SimKmsKeyPolicyCommands } from "./command/key/sim-kms-key-policy-commands.js";
import { SimKmsListKeys } from "./command/key/sim-kms-list-keys.js";
import { SimKmsUpdateKeyDescription } from "./command/key/sim-kms-update-key-description.js";
import { SimKmsRotationCommands } from "./command/rotation/sim-kms-rotation-commands.js";
import { SimKmsRotationReports } from "./command/rotation/sim-kms-rotation-reports.js";
import { SimKmsMacCommands } from "./command/mac/sim-kms-mac-commands.js";
import { SimKmsGetPublicKey } from "./command/sign/sim-kms-get-public-key.js";
import { SimKmsSignCommands } from "./command/sign/sim-kms-sign-commands.js";
import { SimKmsTagCommands } from "./command/tag/sim-kms-tag-commands.js";
import { SimKmsKeyRotationTimer } from "./key/rotation/sim-kms-key-rotation-timer.js";
import { SimKmsKeyFactory } from "./key/sim-kms-key-factory.js";
import { SimKmsKeyMetadataView } from "./key/sim-kms-key-metadata.js";
import { SimKmsKeyStore } from "./key/sim-kms-key-store.js";
import { simKmsTagConditionIam } from "./key/sim-kms-resource-tags.js";

/**
 * How one simulated KMS is put together.
 */
export interface SimKmsProperties {
  readonly accountRegionScope?: SimAwsAccountRegionScope;
  readonly iam?: SimIamInterServiceAuthZ;
  readonly background?: BackgroundScheduler;
}

/**
 * The command areas of one simulated KMS, and the state they share.
 *
 * Every command authorizes against the same IAM and works on the same key
 * store, so the wiring lives here rather than being repeated once per command
 * in the service facade. That keeps SimKms what it should be: state plus
 * delegation.
 */
export class SimKmsCommands {
  public readonly keys: SimKmsKeyStore;
  public readonly key: SimKmsKeyCommands;
  public readonly listKeys: SimKmsListKeys;
  public readonly lifecycle: SimKmsKeyLifecycleCommands;
  public readonly policies: SimKmsKeyPolicyCommands;
  public readonly rotation: SimKmsRotationCommands;
  public readonly rotationReports: SimKmsRotationReports;
  public readonly updateDescription: SimKmsUpdateKeyDescription;
  public readonly aliases: SimKmsAliasCommands;
  public readonly listAliases: SimKmsListAliases;
  public readonly crypto: SimKmsCryptoCommands;
  public readonly reEncrypt: SimKmsReEncrypt;
  public readonly signing: SimKmsSignCommands;
  public readonly publicKeys: SimKmsGetPublicKey;
  public readonly generateDataKey: SimKmsGenerateDataKey;
  public readonly macs: SimKmsMacCommands;
  public readonly tags: SimKmsTagCommands;
  public readonly background: BackgroundScheduler;

  constructor(properties: SimKmsProperties = {}) {
    const {
      accountRegionScope = simAwsAccountRegionScopeFactory.make(),
      background = new BackgroundTasks(),
    } = properties;

    const iam = simIamInRegion(properties.iam, accountRegionScope.regionName);

    const rotationTimer = new SimKmsKeyRotationTimer(background);
    const keyFactory = new SimKmsKeyFactory({
      accountRegionScope,
      clock: background,
      rotationTimer,
    });
    this.keys = new SimKmsKeyStore({ accountRegionScope, keyFactory });

    const authorizer = new SimKmsAuthorizer({
      iam: simKmsTagConditionIam(iam, this.keys),
      accountRegionScope,
    });

    this.background = background;
    this.key = new SimKmsKeyCommands({
      keys: this.keys,
      keyFactory,
      authorizer,
      metadata: new SimKmsKeyMetadataView(accountRegionScope.accountId),
    });
    this.listKeys = new SimKmsListKeys({ keys: this.keys, authorizer });
    this.lifecycle = new SimKmsKeyLifecycleCommands({
      keys: this.keys,
      authorizer,
      background,
      rotationTimer,
    });

    const scope = { keys: this.keys, authorizer };
    this.rotation = new SimKmsRotationCommands({
      ...scope,
      timer: rotationTimer,
      clock: background,
    });
    this.rotationReports = new SimKmsRotationReports(scope);
    this.updateDescription = new SimKmsUpdateKeyDescription(scope);
    this.policies = new SimKmsKeyPolicyCommands({
      keys: this.keys,
      authorizer,
    });
    this.aliases = new SimKmsAliasCommands(scope);
    this.listAliases = new SimKmsListAliases(scope);
    this.crypto = new SimKmsCryptoCommands({ keys: this.keys, authorizer });
    this.reEncrypt = new SimKmsReEncrypt({ keys: this.keys, authorizer });
    this.signing = new SimKmsSignCommands({ keys: this.keys, authorizer });
    this.publicKeys = new SimKmsGetPublicKey({ keys: this.keys, authorizer });
    this.generateDataKey = new SimKmsGenerateDataKey({
      keys: this.keys,
      authorizer,
    });
    this.macs = new SimKmsMacCommands({ keys: this.keys, authorizer });
    this.tags = new SimKmsTagCommands({ keys: this.keys, authorizer });
  }
}
