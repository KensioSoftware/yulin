import { SimSecretsManagerSecretValue } from "../../secret/sim-secrets-manager-secret-value.js";
import type { SimSecretsManagerVersionWriter } from "../../secret/sim-secrets-manager-version-writer.js";
import type { SimSecretsManagerCommandOptions } from "../sim-secrets-manager-command-options.js";
import {
  type SimSecretsManagerSecretAccess,
  simSecretsManagerRequestedSecret,
  simSecretsManagerSecretIdentity,
} from "../sim-secrets-manager-requested-secret.js";
import { requireSecretsManagerRotationToken } from "./sim-secrets-manager-rotation-token.js";
import type { SimSecretsManagerValueReader } from "./sim-secrets-manager-value-reader.js";
import type {
  SimGetSecretValueCommand,
  SimGetSecretValueCommandOutput,
  SimPutSecretValueCommand,
  SimPutSecretValueCommandOutput,
} from "./value.command.js";

interface SimSecretsManagerValueCommandsProperties extends SimSecretsManagerSecretAccess {
  readonly versionWriter: SimSecretsManagerVersionWriter;
  readonly reader: SimSecretsManagerValueReader;
}

/**
 * The commands that read and write a simulated secret's value.
 *
 * These are the two operations application code actually makes: a handler
 * fetching a database password on cold start, and whatever put it there.
 */
export class SimSecretsManagerValueCommands {
  private readonly access: SimSecretsManagerSecretAccess;
  private readonly versionWriter: SimSecretsManagerVersionWriter;
  private readonly reader: SimSecretsManagerValueReader;

  constructor(properties: SimSecretsManagerValueCommandsProperties) {
    this.access = properties;
    this.versionWriter = properties.versionWriter;
    this.reader = properties.reader;
  }

  /**
   * Read a secret's value, defaulting to the version labelled AWSCURRENT.
   *
   * Decryption goes to KMS as the caller, so a secret under a customer managed
   * key needs `kms:Decrypt` on top of `secretsmanager:GetSecretValue`. There is
   * no flag for reading a secret without decrypting it: GetSecretValue either
   * returns the plaintext or fails.
   */
  async get(
    command: SimGetSecretValueCommand,
    options?: SimSecretsManagerCommandOptions,
  ): Promise<SimGetSecretValueCommandOutput> {
    return {
      ...(await this.reader.read(command.input, options?.caller)),
      $metadata: {},
    };
  }

  /**
   * Write a new version of a secret's value.
   *
   * The new version becomes AWSCURRENT unless VersionStages says otherwise,
   * and the version that was current becomes AWSPREVIOUS.
   */
  async put(
    command: SimPutSecretValueCommand,
    options?: SimSecretsManagerCommandOptions,
  ): Promise<SimPutSecretValueCommandOutput> {
    const { input } = command;

    requireSecretsManagerRotationToken(input.RotationToken);

    const secret = simSecretsManagerRequestedSecret(
      this.access,
      "PutSecretValue",
      input.SecretId,
      options,
    );

    const value = SimSecretsManagerSecretValue.required(input);
    const version = await this.versionWriter.write({
      secret,
      value,
      input,
      keyId: secret.kmsKeyId,
      caller: options?.caller,
    });

    return {
      ...simSecretsManagerSecretIdentity(secret),
      VersionId: version.versionId,
      VersionStages: version.stages,
    };
  }
}
