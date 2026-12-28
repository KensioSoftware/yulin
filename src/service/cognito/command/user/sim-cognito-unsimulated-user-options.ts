import { SimCognitoUnsimulatedInput } from "../sim-cognito-unsimulated-input.js";
import type { SimListUsersCommandInput } from "./list-users.command.js";
import type { SimAdminCreateUserCommandInput } from "./user.command.js";

/**
 * Refuses the user operation inputs this simulation does not model.
 *
 * An input that would change which users exist, or where a message goes, is
 * refused rather than dropped.
 */
export class SimCognitoUnsimulatedUserOptions {
  private readonly creation = new SimCognitoUnsimulatedInput("AdminCreateUser");
  private readonly listing = new SimCognitoUnsimulatedInput("ListUsers");

  /**
   * Refuse an `AdminCreateUser` request this simulation cannot honour.
   *
   * `MessageAction: SUPPRESS` records no invitation, which is the difference
   * it makes on real Cognito too. `RESEND` is refused: it invites a user that
   * already exists, and `AdminCreateUser` refuses to create one twice here.
   *
   * `DesiredDeliveryMediums` is refused because the pool picks the medium from
   * the attributes the user has, and a request naming `SMS` for a user with an
   * email address would be recorded as an email.
   *
   * `ValidationData` and `ClientMetadata` are not refused. They exist to reach
   * the pre sign-up and custom message triggers, and both run here, so they
   * reach the handler.
   */
  refuseInCreate(input: SimAdminCreateUserCommandInput): void {
    this.creation.refuseUnless(
      "MessageAction",
      input.MessageAction,
      "SUPPRESS",
      "inviting a user that already exists",
    );
    this.creation.refuse(
      "DesiredDeliveryMediums",
      input.DesiredDeliveryMediums,
      "choosing which of a user's attributes the invitation goes to",
    );
    this.creation.refuse(
      "ForceAliasCreation",
      input.ForceAliasCreation,
      "moving an email or phone number alias to the new user",
    );
  }

  /**
   * Refuse a `ListUsers` request this simulation cannot honour.
   *
   * `Filter` is simulated, by `SimCognitoUserFilter`. `AttributesToGet` is
   * not: answering with every attribute would hand back more than AWS does.
   */
  refuseInList(input: SimListUsersCommandInput): void {
    this.listing.refuse(
      "AttributesToGet",
      input.AttributesToGet,
      "returning only some of each user's attributes",
    );
  }
}
