import type { SimCognitoMessageDelivery } from "../../user-pool/message/sim-cognito-message-delivery.js";
import { simCognitoVerifiableAttributeNames } from "../../user-pool/sim-cognito-auto-verified-attributes.js";
import type { SimCognitoAttributeType } from "../../user-pool/user/sim-cognito-user-attributes.js";
import type {
  SimCognitoAttributeCodes,
  SimCognitoAttributeUpdateScope,
} from "./sim-cognito-attribute-codes.js";
import { SimCognitoContactChange } from "./sim-cognito-contact-change.js";
import { SimCognitoSignInValueCheck } from "./sim-cognito-sign-in-value-check.js";

interface SimCognitoAttributeUpdateProperties {
  readonly codes: SimCognitoAttributeCodes;
}

/**
 * Changes a user's attributes, and has it verify a new email address or phone
 * number.
 *
 * `UpdateUserAttributes` and `AdminUpdateUserAttributes` share this. A changed
 * address is unverified until the user answers with the code sent to it. A
 * pool with `AttributesRequireVerificationBeforeUpdate` keeps the original
 * address in place until then.
 */
export class SimCognitoAttributeUpdate {
  private readonly codes: SimCognitoAttributeCodes;

  constructor(properties: SimCognitoAttributeUpdateProperties) {
    this.codes = properties.codes;
  }

  /**
   * Apply the attributes a request carries, and answer with where the
   * verification codes went.
   */
  async apply(
    scope: SimCognitoAttributeUpdateScope,
    requested: readonly SimCognitoAttributeType[],
  ): Promise<readonly SimCognitoMessageDelivery[]> {
    const { pool, user } = scope;

    new SimCognitoSignInValueCheck(pool).requireFreeFor(user, requested);

    const changes = simCognitoVerifiableAttributeNames.map(
      (name) => new SimCognitoContactChange({ name, pool, user, requested }),
    );
    const held = new Set(
      changes.filter((change) => change.isHeld).map((change) => change.name),
    );

    user.requireWritable(requested);
    user.updateAttributes([
      ...requested.filter(
        ({ Name: name }) => name === undefined || !held.has(name),
      ),
      ...changes.flatMap((change) => change.settled()),
    ]);

    const deliveries: SimCognitoMessageDelivery[] = [];

    for (const change of changes) {
      const value = change.toVerify();

      if (value !== undefined) {
        // One message at a time, in the order the attributes are listed in.
        deliveries.push(
          // oxlint-disable-next-line no-await-in-loop -- keeps message order
          await this.codes.send(scope, {
            name: change.name,
            value,
            occasion: "UpdateUserAttribute",
          }),
        );
      }
    }

    return deliveries;
  }
}
