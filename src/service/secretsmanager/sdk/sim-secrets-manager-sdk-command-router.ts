import {
  simSdkCallerOptions,
  type SimSdkCommandRoute,
  type SimSdkCommandRouter,
} from "../../../sdk/index.js";
import type * as commands from "../command/sim-secrets-manager-command.types.js";
import type {
  SimSecretsManager,
  SimSecretsManagerRequestOptions,
} from "../sim-secrets-manager.js";
import type { SimSecretsManagerSecretOwners } from "./sim-secrets-manager-secret-owners.js";

type SimSecretsManagerRoute = (
  secretsManager: SimSecretsManager,
  command: object,
  options: SimSecretsManagerRequestOptions | undefined,
) => Promise<unknown>;

/**
 * How each SDK Command reaches the simulated operation it names.
 */
const operations: ReadonlyMap<string, SimSecretsManagerRoute> = new Map<
  string,
  SimSecretsManagerRoute
>([
  [
    "CreateSecretCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.createSecret(
        command as commands.SimCreateSecretCommand,
        options,
      ),
  ],
  [
    "DescribeSecretCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.describeSecret(
        command as commands.SimDescribeSecretCommand,
        options,
      ),
  ],
  [
    "UpdateSecretCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.updateSecret(
        command as commands.SimUpdateSecretCommand,
        options,
      ),
  ],
  [
    "ListSecretsCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.listSecrets(command, options),
  ],
  [
    "GetSecretValueCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.getSecretValue(
        command as commands.SimGetSecretValueCommand,
        options,
      ),
  ],
  [
    "BatchGetSecretValueCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.batchGetSecretValue(
        command as commands.SimBatchGetSecretValueCommand,
        options,
      ),
  ],
  [
    "PutSecretValueCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.putSecretValue(
        command as commands.SimPutSecretValueCommand,
        options,
      ),
  ],
  [
    "DeleteSecretCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.deleteSecret(
        command as commands.SimDeleteSecretCommand,
        options,
      ),
  ],
  [
    "RestoreSecretCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.restoreSecret(
        command as commands.SimRestoreSecretCommand,
        options,
      ),
  ],
  [
    "ListSecretVersionIdsCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.listSecretVersionIds(
        command as commands.SimListSecretVersionIdsCommand,
        options,
      ),
  ],
  [
    "UpdateSecretVersionStageCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.updateSecretVersionStage(
        command as commands.SimUpdateSecretVersionStageCommand,
        options,
      ),
  ],
  [
    "RotateSecretCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.rotateSecret(
        command as commands.SimRotateSecretCommand,
        options,
      ),
  ],
  [
    "CancelRotateSecretCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.cancelRotateSecret(
        command as commands.SimCancelRotateSecretCommand,
        options,
      ),
  ],
  [
    "GetRandomPasswordCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.getRandomPassword(command, options),
  ],
  [
    "PutResourcePolicyCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.putResourcePolicy(
        command as commands.SimPutSecretPolicyCommand,
        options,
      ),
  ],
  [
    "GetResourcePolicyCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.getResourcePolicy(
        command as commands.SimSecretPolicyCommand,
        options,
      ),
  ],
  [
    "DeleteResourcePolicyCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.deleteResourcePolicy(
        command as commands.SimSecretPolicyCommand,
        options,
      ),
  ],
  [
    "ValidateResourcePolicyCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.validateResourcePolicy(
        command as commands.SimValidateSecretPolicyCommand,
        options,
      ),
  ],
  [
    "TagResourceCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.tagResource(
        command as commands.SimTagSecretCommand,
        options,
      ),
  ],
  [
    "UntagResourceCommand",
    async (simulated, command, options): Promise<unknown> =>
      await simulated.untagResource(
        command as commands.SimUntagSecretCommand,
        options,
      ),
  ],
]);

/**
 * Routes intercepted SDK Commands to one scoped simulated Secrets Manager.
 *
 * A Command naming a secret by an ARN in another Account goes to the Secrets
 * Manager holding that secret. The secret's resource policy and the caller's
 * identity policies decide it there.
 */
export class SimSecretsManagerSdkCommandRouter implements SimSdkCommandRouter {
  private readonly secretsManager: SimSecretsManager;
  private readonly owners: SimSecretsManagerSecretOwners;

  constructor(
    secretsManager: SimSecretsManager,
    owners: SimSecretsManagerSecretOwners,
  ) {
    this.secretsManager = secretsManager;
    this.owners = owners;
  }

  /**
   * The SDK Command names simulated Secrets Manager can handle.
   */
  supportedCommandNames(): readonly string[] {
    return operations.keys().toArray();
  }

  /**
   * Get the route for an SDK Command name, if simulated Secrets Manager
   * supports it.
   */
  route(commandName: string): SimSdkCommandRoute | undefined {
    const operation = operations.get(commandName);

    if (operation === undefined) {
      return undefined;
    }

    return async (command, context): Promise<unknown> => {
      const { secretsManager, ...options } = this.owners.ownerFor(
        command,
        context.caller,
      ) ?? {
        secretsManager: this.secretsManager,
        ...simSdkCallerOptions(context),
      };

      return await operation(secretsManager, command, options);
    };
  }
}
