import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import {
  SimSecretsManagerError,
  SimSecretsManagerResourceNotFoundException,
} from "../../../secretsmanager/error/sim-secrets-manager.error.js";
import {
  SimSsmParameterNotFound,
  SimSsmValidationException,
} from "../../error/sim-ssm.error.js";
import type { SimSsmSecretReference } from "../../parameter/secret/sim-ssm-secret-reference.js";
import type {
  SimSsmSecretStore,
  SimSsmSecretValue,
} from "../../parameter/secret/sim-ssm-secret-store.js";
import { ssmTextDataType } from "../../parameter/sim-ssm-parameter-version.js";
import type { SimSsmParameterOutput } from "./parameter.command.js";
import type {
  SimSsmFoundParameter,
  SimSsmParameterReadRequest,
} from "./sim-ssm-parameter-read.js";

const millisecondsPerSecond = 1000;

/**
 * Reads a Secrets Manager secret in the shape of a parameter.
 *
 * Parameter Store keeps nothing about a secret it is asked for. Each read goes
 * to Secrets Manager as the caller, who therefore needs
 * `secretsmanager:GetSecretValue` on the secret as well as the SSM permission.
 */
export class SimSsmSecretReader {
  private readonly secrets: (() => SimSsmSecretStore) | undefined;

  constructor(secrets: (() => SimSsmSecretStore) | undefined) {
    this.secrets = secrets;
  }

  /**
   * Read the secret a reference names, or refuse.
   */
  async read(
    reference: SimSsmSecretReference,
    request: SimSsmParameterReadRequest,
  ): Promise<SimSsmFoundParameter> {
    if (request.withDecryption !== true) {
      throw new SimSsmValidationException(
        `WithDecryption must be true to read the Secrets Manager secret ` +
          `'${reference.name}'`,
      );
    }

    const secret = await this.secretValue(reference, request.caller);

    return { name: reference.name, output: this.output(reference, secret) };
  }

  /**
   * Ask Secrets Manager for the secret, reporting its refusals as Parameter
   * Store's own. An IAM or KMS denial passes through untouched.
   */
  private async secretValue(
    reference: SimSsmSecretReference,
    caller: SimAwsCaller | undefined,
  ): Promise<SimSsmSecretValue> {
    const input = {
      SecretId: reference.secretId,
      ...reference.versionSelection(),
    };

    if (this.secrets === undefined) {
      throw new SimSsmParameterNotFound(
        `'${reference.name}' names a Secrets Manager secret, and this ` +
          `simulated Parameter Store was created without a Secrets Manager`,
      );
    }

    try {
      return await this.secrets().getSecretValue({ input }, { caller });
    } catch (error: unknown) {
      if (!(error instanceof SimSecretsManagerError)) {
        throw error;
      }

      const message =
        `An error occurred (${error.name}) when referencing Secrets Manager ` +
        `for '${reference.name}': ${error.message}`;

      if (error instanceof SimSecretsManagerResourceNotFoundException) {
        throw new SimSsmParameterNotFound(message);
      }

      throw new SimSsmValidationException(message);
    }
  }

  /**
   * The secret as a SecureString parameter. The version is always 0, because
   * Parameter Store does not version a reference.
   */
  private output(
    reference: SimSsmSecretReference,
    secret: SimSsmSecretValue,
  ): SimSsmParameterOutput {
    if (secret.SecretString === undefined) {
      throw new SimSsmValidationException(
        `The secret '${reference.name}' holds a binary value. Reading one ` +
          `through Parameter Store is not simulated.`,
      );
    }

    return {
      ARN: secret.ARN,
      Name: reference.name,
      Type: "SecureString",
      Value: secret.SecretString,
      Version: 0,
      DataType: ssmTextDataType,
      LastModifiedDate: secret.CreatedDate,
      Selector: reference.selector,
      SourceResult: this.sourceResult(secret),
    };
  }

  /**
   * The GetSecretValue answer as JSON, with its date in epoch seconds.
   */
  private sourceResult(secret: SimSsmSecretValue): string {
    const { ARN, Name, VersionId, SecretString, VersionStages } = secret;
    const createdAt = secret.CreatedDate?.getTime();

    return JSON.stringify({
      ARN,
      Name,
      VersionId,
      SecretString,
      VersionStages,
      CreatedDate:
        createdAt === undefined ? undefined : createdAt / millisecondsPerSecond,
    });
  }
}
