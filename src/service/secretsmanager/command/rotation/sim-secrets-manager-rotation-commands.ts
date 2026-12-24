import { randomUUID } from "node:crypto";
import type { SimSecretsManagerRotationTimer } from "../../rotation/sim-secrets-manager-rotation-timer.js";
import type { SimSecretsManagerRotator } from "../../rotation/sim-secrets-manager-rotator.js";
import {
  requireNoUnfinishedRotation,
  requireUnusedRotationToken,
} from "../../rotation/sim-secrets-manager-unfinished-rotation.js";
import type { SimSecretsManagerSecret } from "../../secret/sim-secrets-manager-secret.js";
import { simSecretsManagerConditions } from "../authorize/sim-secrets-manager-conditions.js";
import type { SimSecretsManagerCommandOptions } from "../sim-secrets-manager-command-options.js";
import {
  type SimSecretsManagerSecretAccess,
  simSecretsManagerRequestedSecret,
  simSecretsManagerSecretIdentity,
} from "../sim-secrets-manager-requested-secret.js";
import { refuseUnsimulatedSecretsManagerInput } from "../sim-secrets-manager-unsimulated-input.js";
import type {
  SimCancelRotateSecretCommand,
  SimRotateSecretCommand,
  SimRotateSecretCommandOutput,
} from "./rotation.command.js";
import { simSecretsManagerRequestedRotation } from "./sim-secrets-manager-requested-rotation.js";

interface SimSecretsManagerRotationCommandsProperties extends SimSecretsManagerSecretAccess {
  readonly rotator: SimSecretsManagerRotator;
  readonly timer: SimSecretsManagerRotationTimer;
}

/**
 * The commands that configure, start and cancel a secret's rotation.
 */
export class SimSecretsManagerRotationCommands {
  private readonly collaborators: SimSecretsManagerRotationCommandsProperties;

  constructor(properties: SimSecretsManagerRotationCommandsProperties) {
    this.collaborators = properties;
  }

  /**
   * Turn rotation on for a secret, and rotate it.
   *
   * The answer comes back before the rotation function has run. With
   * RotateImmediately off, only the function's testSecret step runs and the
   * secret keeps its value until its next rotation window.
   */
  rotate(
    command: SimRotateSecretCommand,
    options?: SimSecretsManagerCommandOptions,
  ): SimRotateSecretCommandOutput {
    const { input } = command;

    refuseUnsimulatedSecretsManagerInput("RotateSecret", input, [
      "ExternalSecretRotationMetadata",
      "ExternalSecretRotationRoleArn",
    ]);

    const { authorizer, rotator, timer } = this.collaborators;
    const secret = this.requested("RotateSecret", input, options, {
      "secretsmanager:RotationLambdaARN": input.RotationLambdaARN,
      "secretsmanager:RotateImmediately": input.RotateImmediately ?? true,
      "secretsmanager:ModifyRotationRules": input.RotationRules !== undefined,
    });
    const rotation = simSecretsManagerRequestedRotation(secret, input);

    authorizer.authorizeRotationFunction(rotation.functionArn, options?.caller);
    rotator.requireInvocable(secret, rotation.functionArn);

    const versionId = input.ClientRequestToken ?? randomUUID();

    requireNoUnfinishedRotation(secret);
    requireUnusedRotationToken(secret, versionId);
    secret.rotation = rotation;
    timer.arm(secret);

    if (input.RotateImmediately === false) {
      rotator.test(secret, rotation, versionId);
    } else {
      rotator.rotate(secret, versionId);
    }

    return {
      ...simSecretsManagerSecretIdentity(secret),
      VersionId: versionId,
    };
  }

  /**
   * Turn rotation off for a secret, and stop a rotation in progress.
   *
   * AWSPENDING stays wherever the rotation left it.
   */
  cancel(
    command: SimCancelRotateSecretCommand,
    options?: SimSecretsManagerCommandOptions,
  ): SimRotateSecretCommandOutput {
    const secret = this.requested("CancelRotateSecret", command.input, options);
    const versionId = secret.rotation?.run?.versionId;

    secret.rotation?.cancel();

    return {
      ...simSecretsManagerSecretIdentity(secret),
      VersionId: versionId,
    };
  }

  private requested(
    action: string,
    input: SimCancelRotateSecretCommand["input"],
    options: SimSecretsManagerCommandOptions | undefined,
    conditions: Parameters<typeof simSecretsManagerConditions>[0] = {},
  ): SimSecretsManagerSecret {
    return simSecretsManagerRequestedSecret(
      this.collaborators,
      action,
      input.SecretId,
      options,
      simSecretsManagerConditions(conditions),
    );
  }
}
