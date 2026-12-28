import { SimCognitoInvalidParameterException } from "../error/sim-cognito.error.js";
import { simCognitoVerifiableAttributeNames } from "./sim-cognito-auto-verified-attributes.js";

/**
 * The `UserAttributeUpdateSettings` of a pool, in the shape Cognito reads and
 * reports it.
 *
 * https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_UserAttributeUpdateSettingsType.html
 */
export interface SimCognitoUserAttributeUpdateSettingsType {
  readonly AttributesRequireVerificationBeforeUpdate?:
    | readonly string[]
    | undefined;
}

/**
 * Which of a user's attributes keep their original value until the user has
 * verified the new one.
 *
 * This is what `keepOriginal` on a CDK `UserPool` turns on.
 */
export class SimCognitoAttributeUpdateSettings {
  private readonly names: readonly string[] | undefined;

  constructor(requested?: SimCognitoUserAttributeUpdateSettingsType) {
    this.names = requested?.AttributesRequireVerificationBeforeUpdate?.map(
      (name) => SimCognitoAttributeUpdateSettings.requireVerifiable(name),
    );
  }

  private static requireVerifiable(name: string): string {
    if (!simCognitoVerifiableAttributeNames.includes(name)) {
      throw new SimCognitoInvalidParameterException(
        `AttributesRequireVerificationBeforeUpdate '${name}' is not an ` +
          `attribute Cognito can verify. Only ` +
          `${simCognitoVerifiableAttributeNames.join(" and ")} can be`,
      );
    }

    return name;
  }

  /**
   * Whether an attribute waits for the new value to be verified.
   */
  keepsOriginal(attributeName: string): boolean {
    return this.names?.includes(attributeName) ?? false;
  }

  /**
   * The setting as a described pool reports it, or nothing where the request
   * did not set it.
   */
  toOutput(): SimCognitoUserAttributeUpdateSettingsType | undefined {
    if (this.names === undefined) {
      return undefined;
    }

    return { AttributesRequireVerificationBeforeUpdate: [...this.names] };
  }
}
