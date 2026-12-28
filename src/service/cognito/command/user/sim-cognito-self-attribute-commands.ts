import { simCognitoCodeDelivery } from "../../user-pool/message/sim-cognito-code-delivery.js";
import type { SimCognitoAttributeUpdate } from "./sim-cognito-attribute-update.js";
import type {
  SimDeleteUserAttributesCommand,
  SimDeleteUserAttributesCommandOutput,
  SimUpdateUserAttributesCommand,
  SimUpdateUserAttributesCommandOutput,
} from "./self-service.command.js";
import { requireSimCognitoOwnAttributes } from "./sim-cognito-self-attribute-names.js";
import type { SimCognitoTokenUser } from "./sim-cognito-token-user.js";

interface SimCognitoSelfAttributeCommandsProperties {
  readonly tokenUser: SimCognitoTokenUser;
  readonly attributeUpdate: SimCognitoAttributeUpdate;
}

/**
 * The commands a signed-in user changes its own attributes with.
 *
 * Each one is authorized by the user's access token, and real Cognito
 * evaluates no IAM policy for any of them.
 */
export class SimCognitoSelfAttributeCommands {
  private readonly tokenUser: SimCognitoTokenUser;
  private readonly attributeUpdate: SimCognitoAttributeUpdate;

  constructor(properties: SimCognitoSelfAttributeCommandsProperties) {
    this.tokenUser = properties.tokenUser;
    this.attributeUpdate = properties.attributeUpdate;
  }

  /**
   * Change the signed-in user's attributes.
   */
  async update(
    command: SimUpdateUserAttributesCommand,
  ): Promise<SimUpdateUserAttributesCommandOutput> {
    const { input } = command;
    const scope = this.tokenUser.require(
      input.AccessToken,
      "UpdateUserAttributes",
    );
    const attributes = input.UserAttributes ?? [];

    requireSimCognitoOwnAttributes(attributes.map(({ Name: name }) => name));

    const deliveries = await this.attributeUpdate.apply(
      { ...scope, clientMetadata: input.ClientMetadata },
      attributes,
    );

    return {
      $metadata: {},
      CodeDeliveryDetailsList: deliveries.map((delivery) =>
        simCognitoCodeDelivery(delivery),
      ),
    };
  }

  /**
   * Delete some of the signed-in user's attributes.
   */
  delete(
    command: SimDeleteUserAttributesCommand,
  ): SimDeleteUserAttributesCommandOutput {
    const { input } = command;
    const { user } = this.tokenUser.require(
      input.AccessToken,
      "DeleteUserAttributes",
    );
    const names = input.UserAttributeNames ?? [];

    requireSimCognitoOwnAttributes(names);
    user.deleteAttributes(names);

    return { $metadata: {} };
  }
}
