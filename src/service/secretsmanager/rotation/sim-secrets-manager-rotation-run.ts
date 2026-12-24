import { randomUUID } from "node:crypto";
import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import type { SimSecretsManagerSecret } from "../secret/sim-secrets-manager-secret.js";
import type { SimSecretsManagerSecretVersion } from "../secret/sim-secrets-manager-secret-version.js";
import type {
  SimSecretsManagerRotationFunctions,
  SimSecretsManagerRotationStep,
} from "./sim-secrets-manager-rotation-functions.js";
import { requireSecretsManagerCanInvoke } from "./sim-secrets-manager-rotation-permission.js";
import type { SimSecretsManagerRotation } from "./sim-secrets-manager-rotation.js";

interface SimSecretsManagerRotationRunnerProperties {
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly functions: SimSecretsManagerRotationFunctions;
}

/**
 * One run of a rotation function over some of the rotation steps.
 */
export interface SimSecretsManagerRotationRunRequest {
  readonly secret: SimSecretsManagerSecret;
  readonly rotation: SimSecretsManagerRotation;
  readonly version: SimSecretsManagerSecretVersion;
  readonly steps: readonly SimSecretsManagerRotationStep[];

  /** Called once every step has succeeded. */
  readonly finished?: () => void;

  /** Called however the run ends. */
  readonly ended?: () => void;
}

/**
 * Works through the steps of a rotation.
 */
export class SimSecretsManagerRotationRunner {
  private readonly accountRegionScope: SimAwsAccountRegionScope;
  private readonly functions: SimSecretsManagerRotationFunctions;

  constructor(properties: SimSecretsManagerRotationRunnerProperties) {
    this.accountRegionScope = properties.accountRegionScope;
    this.functions = properties.functions;
  }

  /**
   * Refuse a function Secrets Manager cannot invoke for a secret.
   */
  requireInvocable(secret: SimSecretsManagerSecret, functionArn: string): void {
    requireSecretsManagerCanInvoke(this.functions, {
      functionArn,
      secretArn: secret.arn.value,
      accountId: this.accountRegionScope.accountId,
    });
  }

  /**
   * Begin a run, answering the task that works through its steps.
   *
   * The first step to fail ends the run, and the rotation keeps the failure.
   */
  begin(request: SimSecretsManagerRotationRunRequest): () => Promise<void> {
    const { rotation, version } = request;
    const run = { versionId: version.versionId };
    rotation.run = run;

    return async () => {
      try {
        for (const step of request.steps) {
          // CancelRotateSecret takes the run away, and no step follows it.
          if (rotation.run !== run) {
            return;
          }

          // oxlint-disable-next-line no-await-in-loop -- each step needs the last
          await this.invoke(request, step);
        }

        request.finished?.();
        rotation.lastFailure = undefined;
      } catch (error) {
        rotation.lastFailure =
          error instanceof Error ? error : new Error(String(error));
      } finally {
        request.ended?.();

        if (rotation.run === run) {
          rotation.run = undefined;
        }
      }
    };
  }

  private async invoke(
    request: SimSecretsManagerRotationRunRequest,
    step: SimSecretsManagerRotationStep,
  ): Promise<void> {
    const { secret, rotation, version } = request;

    this.requireInvocable(secret, rotation.functionArn);
    secret.requireNotScheduledForDeletion();

    await this.functions.invoke(rotation.functionArn, {
      Step: step,
      SecretId: secret.arn.value,
      ClientRequestToken: version.versionId,
      RotationToken: randomUUID(),
    });
  }
}
