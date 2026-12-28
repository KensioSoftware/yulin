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

    const changes = simCognitoVerifiableAttributeNames.map(
      (name) => new SimCognitoContactChange({ name, pool, user, requested }),
    );
    const held = new Set(
      changes.filter((change) => change.isHeld).map((change) => change.name),
    );

    const settled = changes.flatMap((change) => change.settled());

    // A held value settled by this request is one it does not name itself, and
    // another user can have taken it since.
    new SimCognitoSignInValueCheck(pool).requireFreeFor(user, [
      ...requested,
      ...settled,
    ]);
    user.requireWritable(requested);
    user.updateAttributes([
      ...requested.filter(
        ({ Name: name }) => name === undefined || !held.has(name),
      ),
      ...settled,
    ]);

    // Every superseded code is forgotten before the first message is awaited.
    // A code for the old phone number would otherwise verify the new one while
    // the email was being sent.
    const toVerify = changes.map((change) => ({
      name: change.name,
      value: change.toVerify(),
    }));
    const deliveries: SimCognitoMessageDelivery[] = [];

    for (const { name, value } of toVerify) {
      if (value !== undefined) {
        // One message at a time, in the order the attributes are listed in.
        deliveries.push(
          // oxlint-disable-next-line no-await-in-loop -- keeps message order
          await this.codes.send(scope, {
            name,
            value,
            occasion: "UpdateUserAttribute",
          }),
        );
      }
    }

    return deliveries;
  }
}
