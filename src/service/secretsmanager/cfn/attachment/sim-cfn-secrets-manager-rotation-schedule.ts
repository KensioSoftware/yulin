import type { SimCfnResourceCallerOptions } from "../../../cloudformation/resource/caller/sim-cfn-resource-caller-options.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import {
  SimSecretsManagerRotationFunctionMissing,
  SimSecretsManagerUnsimulatedScheduleException,
} from "../../error/sim-secrets-manager.error.js";
import type { SimSecretsManagerSecret } from "../../secret/sim-secrets-manager-secret.js";
import type { SimSecretsManager } from "../../sim-secrets-manager.js";
import { simCfnSecretsManagerDeclares } from "../sim-cfn-secrets-manager-ignored-properties.js";
import {
  type SimCfnSecretsManagerResourceType,
  unsupportedSimCfnSecretsManagerResource,
} from "../sim-cfn-secrets-manager-resource-type.js";
import {
  simCfnSecretsManagerAttachedSecret,
  simCfnSecretsManagerChangeableSecret,
} from "./sim-cfn-secrets-manager-attached-secret.js";
import { simCfnSecretsManagerRotationRequest } from "./sim-cfn-secrets-manager-rotation-request.js";

/**
 * The properties that ask for a rotation this simulation has no function to
 * run.
 */
const unsimulatedRotations = [
  "HostedRotationLambda",
  "ExternalSecretRotationMetadata",
  "ExternalSecretRotationRoleArn",
];

/**
 * Deploys AWS::SecretsManager::RotationSchedule Resources.
 *
 * Rotation is turned on with the ordinary RotateSecret command. The secret
 * rotates as the Stack deploys unless RotateImmediatelyOnUpdate is false.
 *
 * A schedule that needs a function the simulation does not hold is skipped.
 * That covers a function AWS hosts and one whose own Resource was skipped.
 */
export class SimCfnSecretsManagerRotationSchedule implements SimCfnSecretsManagerResourceType {
  private readonly secretsManager: SimSecretsManager;

  constructor(secretsManager: SimSecretsManager) {
    this.secretsManager = secretsManager;
  }

  /**
   * Turn rotation on for the secret the Resource names.
   */
  async create(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    options?: SimCfnResourceCallerOptions,
  ): Promise<SimSecretsManagerSecret> {
    const unsimulated = unsimulatedRotations.find((name) =>
      simCfnSecretsManagerDeclares(properties, name),
    );

    if (unsimulated !== undefined) {
      throw unsupportedSimCfnSecretsManagerResource(
        `RotationSchedule with ${unsimulated}`,
      );
    }

    const secret = simCfnSecretsManagerAttachedSecret(
      this.secretsManager,
      resource,
      properties,
    );

    try {
      await this.secretsManager.rotateSecret(
        {
          input: {
            SecretId: secret.arn.value,
            ...simCfnSecretsManagerRotationRequest(resource, properties),
          },
        },
        options,
      );
    } catch (error) {
      if (
        error instanceof SimSecretsManagerRotationFunctionMissing ||
        error instanceof SimSecretsManagerUnsimulatedScheduleException
      ) {
        throw unsupportedSimCfnSecretsManagerResource(
          `RotationSchedule: ${error.message}`,
        );
      }

      throw error;
    }

    return secret;
  }

  /**
   * Turn rotation off for the secret.
   */
  async delete(
    resource: SimCfnResource,
    options?: SimCfnResourceCallerOptions,
  ): Promise<void> {
    const secret = simCfnSecretsManagerChangeableSecret(
      this.secretsManager,
      resource,
    );

    if (secret) {
      await this.secretsManager.cancelRotateSecret(
        { input: { SecretId: secret.arn.value } },
        options,
      );
    }
  }
}
