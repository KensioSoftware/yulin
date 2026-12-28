import type { SimCognitoUserPoolClient } from "../../user-pool/client/sim-cognito-user-pool-client.js";
import { SimCognitoMessageDelivery } from "../../user-pool/message/sim-cognito-message-delivery.js";
import type { SimCognitoMessageOccasion } from "../../user-pool/message/sim-cognito-message-occasion.js";
import type { SimCognitoPoolMessenger } from "../../user-pool/message/sim-cognito-pool-messenger.js";
import type { SimCognitoUserPool } from "../../user-pool/sim-cognito-user-pool.js";
import type { SimCognitoUser } from "../../user-pool/user/sim-cognito-user.js";

interface SimCognitoAttributeCodesProperties {
  readonly messenger: SimCognitoPoolMessenger;
}

/**
 * Whose attributes are changing, and what the request passed on to the pool's
 * `CustomMessage` trigger.
 */
export interface SimCognitoAttributeUpdateScope {
  readonly pool: SimCognitoUserPool;
  readonly user: SimCognitoUser;

  /** The app client the user signed in through, for a self-service request. */
  readonly client?: SimCognitoUserPoolClient | undefined;
  readonly clientMetadata?: Readonly<Record<string, string>> | undefined;
}

/**
 * The address a code goes to, and what made the pool send it.
 */
interface SimCognitoAttributeToVerify {
  readonly name: string;
  readonly value: string;
  readonly occasion: SimCognitoMessageOccasion;
}

/**
 * Sends the codes a user verifies an email address or phone number with.
 */
export class SimCognitoAttributeCodes {
  private readonly messenger: SimCognitoPoolMessenger;

  constructor(properties: SimCognitoAttributeCodesProperties) {
    this.messenger = properties.messenger;
  }

  /**
   * Issue a code for one attribute and send it to the address being verified.
   */
  async send(
    scope: SimCognitoAttributeUpdateScope,
    attribute: SimCognitoAttributeToVerify,
  ): Promise<SimCognitoMessageDelivery> {
    const delivery = SimCognitoMessageDelivery.toAttribute(
      attribute.name,
      attribute.value,
    );

    await this.messenger.send({
      ...scope,
      delivery,
      occasion: attribute.occasion,
      code: scope.user.verification.issue(attribute.name),
    });

    return delivery;
  }
}
