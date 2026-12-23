import {
  type BackgroundScheduler,
  BackgroundTasks,
} from "../../util/background/background.js";
import type { SimSdkCommandRouter } from "../../sdk/router/sim-sdk-command-router.type.js";
import type { SimAwsCaller } from "../aws/caller/sim-aws-caller.js";
import type { SimAwsAccountRegionScope } from "../aws/sim-aws-account-region-scope.js";
import { simAwsAccountRegionScopeFactory } from "../aws/sim-aws-account-region-scope.factory.js";
import type { SimIamInterServiceAuthZ } from "../iam/authorize/sim-iam-inter-service-auth-z.js";
import { simIamInRegion } from "../iam/authorize/sim-iam-region-auth-z.js";
import { SimKms } from "../kms/index.js";
import { SimSecretsManagerCfnResourceFactory } from "./cfn/sim-cfn-secrets-manager-resource-factory.js";
import { SimSecretsManagerCommandHandlers } from "./command/sim-secrets-manager-command-handlers.js";
import type * as simSecretsManagerCommands from "./command/sim-secrets-manager-command.types.js";
import {
  SimSecretsManagerNoRotationFunctions,
  type SimSecretsManagerRotationFunctions,
} from "./rotation/sim-secrets-manager-rotation-functions.js";
import { SimSecretsManagerAdministration } from "./sim-secrets-manager-administration.js";
import type { SimSecretsManagerSecret } from "./secret/sim-secrets-manager-secret.js";
import { SimSecretsManagerSecretStore } from "./secret/sim-secrets-manager-secret-store.js";
import type { SimSecretsManagerKmsCrypto } from "./secret/sim-secrets-manager-kms-crypto.js";
import { SimSecretsManagerSdkCommandRouter } from "./sdk/sim-secrets-manager-sdk-command-router.js";
import {
  type SimSecretsManagerSecretOwners,
  SimSecretsManagerNoOtherOwners,
} from "./sdk/sim-secrets-manager-secret-owners.js";

export interface SimSecretsManagerRequestOptions {
  readonly caller?: SimAwsCaller;
}

interface SimSecretsManagerProperties {
  readonly accountRegionScope?: SimAwsAccountRegionScope;
  readonly iam?: SimIamInterServiceAuthZ;
  readonly background?: BackgroundScheduler;

  /**
   * The simulated KMS that secret values are encrypted through. One is created
   * for this scope when none is supplied, so a standalone SimSecretsManager
   * still encrypts rather than quietly storing secrets in the clear.
   */
  readonly kms?: SimSecretsManagerKmsCrypto;

  /**
   * The Lambda functions a secret can be rotated with. A standalone
   * SimSecretsManager has none.
   */
  readonly rotationFunctions?: SimSecretsManagerRotationFunctions;

  /**
   * Finds the Secrets Manager holding a secret another Account owns.
   */
  readonly secretOwners?: SimSecretsManagerSecretOwners;
}

/**
 * Simulated Secrets Manager. Handles SDK commands. Emulates AWS behaviour and
 * state.
 *
 * Secrets are scoped to an account and region, as they are on real AWS: a
 * secret name is unique within one of those scopes and nowhere wider.
 */
export class SimSecretsManager extends SimSecretsManagerAdministration {
  protected readonly commands: SimSecretsManagerCommandHandlers;
  protected readonly background: BackgroundScheduler;

  private readonly secrets: SimSecretsManagerSecretStore;
  private readonly sdkRouter: SimSecretsManagerSdkCommandRouter;
  private readonly cfnFactory = new SimSecretsManagerCfnResourceFactory({
    secretsManager: this,
  });

  constructor(properties: SimSecretsManagerProperties = {}) {
    super();

    const {
      accountRegionScope = simAwsAccountRegionScopeFactory.make(),
      background = new BackgroundTasks(),
      rotationFunctions = new SimSecretsManagerNoRotationFunctions(),
      secretOwners = new SimSecretsManagerNoOtherOwners(),
    } = properties;

    const iam = simIamInRegion(properties.iam, accountRegionScope.regionName);

    const { kms = new SimKms({ accountRegionScope, iam, background }) } =
      properties;

    this.background = background;
    this.secrets = new SimSecretsManagerSecretStore({ accountRegionScope });
    this.commands = new SimSecretsManagerCommandHandlers({
      accountRegionScope,
      secrets: this.secrets,
      iam,
      kms,
      background,
      rotationFunctions,
    });
    this.sdkRouter = new SimSecretsManagerSdkCommandRouter(this, secretOwners);
  }

  /**
   * Find a secret by friendly name, full ARN or partial ARN.
   *
   * This is the simulator's own accessor, for tests seeding or inspecting
   * secret state without going through a Command and its authorization.
   */
  findSecret(secretId: string): SimSecretsManagerSecret | undefined {
    return this.secrets.find(secretId);
  }

  /**
   * Handle a CreateSecret Command from the SDK.
   */
  async createSecret(
    command: simSecretsManagerCommands.SimCreateSecretCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimCreateSecretCommandOutput> {
    await this.background.sequence();
    return await this.commands.secret.create(command, options);
  }

  /**
   * Handle a DescribeSecret Command from the SDK.
   */
  async describeSecret(
    command: simSecretsManagerCommands.SimDescribeSecretCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimDescribeSecretCommandOutput> {
    await this.background.sequence();
    return this.commands.secret.describe(command, options);
  }

  /**
   * Handle an UpdateSecret Command from the SDK.
   */
  async updateSecret(
    command: simSecretsManagerCommands.SimUpdateSecretCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimUpdateSecretCommandOutput> {
    await this.background.sequence();
    return await this.commands.update.handle(command, options);
  }

  /**
   * Handle a ListSecrets Command from the SDK.
   */
  async listSecrets(
    command: simSecretsManagerCommands.SimListSecretsCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimListSecretsCommandOutput> {
    await this.background.sequence();
    return this.commands.list.handle(command, options);
  }

  /**
   * Handle a GetSecretValue Command from the SDK.
   */
  async getSecretValue(
    command: simSecretsManagerCommands.SimGetSecretValueCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimGetSecretValueCommandOutput> {
    await this.background.sequence();
    return await this.commands.value.get(command, options);
  }

  /**
   * Handle a PutSecretValue Command from the SDK.
   */
  async putSecretValue(
    command: simSecretsManagerCommands.SimPutSecretValueCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimPutSecretValueCommandOutput> {
    await this.background.sequence();
    return await this.commands.value.put(command, options);
  }

  /**
   * Handle a DeleteSecret Command from the SDK.
   */
  async deleteSecret(
    command: simSecretsManagerCommands.SimDeleteSecretCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimDeleteSecretCommandOutput> {
    await this.background.sequence();
    return this.commands.lifecycle.delete(command, options);
  }

  /**
   * Handle a RestoreSecret Command from the SDK.
   */
  async restoreSecret(
    command: simSecretsManagerCommands.SimRestoreSecretCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimRestoreSecretCommandOutput> {
    await this.background.sequence();
    return this.commands.lifecycle.restore(command, options);
  }

  /**
   * Handle a BatchGetSecretValue Command from the SDK.
   */
  async batchGetSecretValue(
    command: simSecretsManagerCommands.SimBatchGetSecretValueCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimBatchGetSecretValueCommandOutput> {
    await this.background.sequence();
    return await this.commands.batch.handle(command, options);
  }

  /**
   * Handle a ListSecretVersionIds Command from the SDK.
   */
  async listSecretVersionIds(
    command: simSecretsManagerCommands.SimListSecretVersionIdsCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimListSecretVersionIdsCommandOutput> {
    await this.background.sequence();
    return this.commands.version.list(command, options);
  }

  /**
   * Handle an UpdateSecretVersionStage Command from the SDK.
   */
  async updateSecretVersionStage(
    command: simSecretsManagerCommands.SimUpdateSecretVersionStageCommand,
    options?: SimSecretsManagerRequestOptions,
  ): Promise<simSecretsManagerCommands.SimUpdateSecretVersionStageCommandOutput> {
    await this.background.sequence();
    return this.commands.version.updateStage(command, options);
  }

  /**
   * Get this service's CloudFormation Resource factory, which creates
   * simulated secrets from AWS::SecretsManager::* Resources.
   */
  cfnResourceFactory(): SimSecretsManagerCfnResourceFactory {
    return this.cfnFactory;
  }

  /**
   * Get this service's SDK Command router for SDK client interception.
   */
  sdkCommandRouter(): SimSdkCommandRouter {
    return this.sdkRouter;
  }
}
