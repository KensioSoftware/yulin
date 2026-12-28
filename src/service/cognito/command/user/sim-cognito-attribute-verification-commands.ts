import { simCognitoCodeDelivery } from "../../user-pool/message/sim-cognito-code-delivery.js";
import type {
  SimGetUserAttributeVerificationCodeCommand,
  SimGetUserAttributeVerificationCodeCommandOutput,
  SimVerifyUserAttributeCommand,
  SimVerifyUserAttributeCommandOutput,
} from "./self-service.command.js";
import type { SimCognitoAttributeCodes } from "./sim-cognito-attribute-codes.js";
import {
  requireSimCognitoValueToVerify,
  requireSimCognitoVerifiableAttribute,
} from "./sim-cognito-self-attribute-names.js";
import { SimCognitoSignInValueCheck } from "./sim-cognito-sign-in-value-check.js";
import type { SimCognitoTokenUser } from "./sim-cognito-token-user.js";

interface SimCognitoAttributeVerificationCommandsProperties {
  readonly tokenUser: SimCognitoTokenUser;
  readonly codes: SimCognitoAttributeCodes;
}

/**
 * The commands a signed-in user verifies an email address or phone number
 * with.
 */
export class SimCognitoAttributeVerificationCommands {
  private readonly tokenUser: SimCognitoTokenUser;
  private readonly codes: SimCognitoAttributeCodes;

  constructor(properties: SimCognitoAttributeVerificationCommandsProperties) {
    this.tokenUser = properties.tokenUser;
    this.codes = properties.codes;
  }

  /**
   * Send the signed-in user a code to verify an attribute with.
   *
   * A value the pool is holding until it is verified is the one the code goes
   * to.
   */
  async sendCode(
    command: SimGetUserAttributeVerificationCodeCommand,
  ): Promise<SimGetUserAttributeVerificationCodeCommandOutput> {
    const { input } = command;
    const scope = this.tokenUser.require(
      input.AccessToken,
      "GetUserAttributeVerificationCode",
    );
    const name = requireSimCognitoVerifiableAttribute(input.AttributeName);
    const value = requireSimCognitoValueToVerify(scope.user, name);

    const delivery = await this.codes.send(
      { ...scope, clientMetadata: input.ClientMetadata },
      { name, value, occasion: "VerifyUserAttribute" },
    );

    return {
      $metadata: {},
      CodeDeliveryDetails: simCognitoCodeDelivery(delivery),
    };
  }

  /**
   * Verify an attribute with the code sent to it.
   *
   * A value the pool was holding replaces the original here. Another user may
   * have taken it in the meantime, and that is refused.
   */
  verify(
    command: SimVerifyUserAttributeCommand,
  ): SimVerifyUserAttributeCommandOutput {
    const { input } = command;
    const { pool, user } = this.tokenUser.require(
      input.AccessToken,
      "VerifyUserAttribute",
    );
    const name = requireSimCognitoVerifiableAttribute(input.AttributeName);

    user.verification.require(name, input.Code);

    const pending = user.verification.pendingValue(name);

    if (pending !== undefined) {
      const replacement = [{ Name: name, Value: pending }];

      new SimCognitoSignInValueCheck(pool).requireFreeFor(user, replacement);
      user.updateAttributes(replacement);
    }

    user.verification.forget(name);
    user.verifyAttributes([name]);

    return { $metadata: {} };
  }
}
