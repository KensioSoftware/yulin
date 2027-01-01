import { simIamTagOnCreate } from "../../../iam/tag/sim-iam-tag-on-create.js";
import type { SimClock } from "../../../../util/clock/sim-clock.js";
import type { SimSesIdentityStore } from "../../identity/sim-ses-identity-store.js";
import {
  requiredSimSesIdentityName,
  simSesIdentityType,
} from "../../identity/sim-ses-identity-name.js";
import type { SimSesIdentity } from "../../identity/sim-ses-identity.js";
import type { SimSesConfigurationSetStore } from "../../configuration-set/sim-ses-configuration-set-store.js";
import type { SimSesAuthorizer } from "../authorize/sim-ses-authorizer.js";
import { SimSesPage } from "../sim-ses-page.js";
import type { SimSesRequestOptions } from "../sim-ses-request-options.js";
import type {
  SimCreateEmailIdentityCommand,
  SimCreateEmailIdentityCommandOutput,
  SimDeleteEmailIdentityCommand,
  SimDeleteEmailIdentityCommandOutput,
  SimGetEmailIdentityCommand,
  SimGetEmailIdentityCommandOutput,
  SimListEmailIdentitiesCommand,
  SimListEmailIdentitiesCommandOutput,
  SimSesIdentityInfo,
} from "./identity.command.js";
import {
  simSesDkimAttributes,
  simSesIdentityDetails,
} from "./sim-ses-identity-attributes.js";
import { simSesIdentityInputSettings } from "./sim-ses-identity-input-settings.js";

interface SimSesIdentityCommandsProperties {
  readonly identities: SimSesIdentityStore;
  readonly configurationSets: SimSesConfigurationSetStore;
  readonly authorizer: SimSesAuthorizer;
  readonly clock: SimClock;
}

/**
 * The commands that make, read, list and remove email identities.
 *
 * A new identity is never verified. Real SES starts one pending and waits on
 * an emailed link or a DNS record, so a test that creates an identity and
 * sends from it straight away should see the same refusal an account gives,
 * rather than a simulator being helpful.
 */
export class SimSesIdentityCommands {
  readonly #identities: SimSesIdentityStore;
  readonly #configurationSets: SimSesConfigurationSetStore;
  readonly #authorizer: SimSesAuthorizer;
  readonly #clock: SimClock;

  constructor(properties: SimSesIdentityCommandsProperties) {
    this.#identities = properties.identities;
    this.#configurationSets = properties.configurationSets;
    this.#authorizer = properties.authorizer;
    this.#clock = properties.clock;
  }

  /**
   * Begin verifying an email address or a domain.
   *
   * A request carrying tags needs `ses:TagResource` on the identity as well,
   * and both actions see the tags as `aws:RequestTag/<key>` and
   * `aws:TagKeys`.
   */
  createEmailIdentity(
    command: SimCreateEmailIdentityCommand,
    options?: SimSesRequestOptions,
  ): SimCreateEmailIdentityCommandOutput {
    const emailIdentity = requiredSimSesIdentityName(
      command.input.EmailIdentity,
    );

    const request = simIamTagOnCreate(
      "ses:CreateEmailIdentity",
      "ses:TagResource",
      command.input.Tags,
    );

    for (const action of request.actions) {
      this.#authorizer.authorizeIdentity(
        action,
        emailIdentity,
        options?.caller,
        request.conditions,
      );
    }

    if (command.input.ConfigurationSetName !== undefined) {
      this.#configurationSets.require(command.input.ConfigurationSetName);
    }

    const identity = this.#identities.create(
      emailIdentity,
      this.#clock.now(),
      simSesIdentityInputSettings(
        command.input,
        simSesIdentityType(emailIdentity),
      ),
    );

    return {
      $metadata: {},
      IdentityType: identity.identityType,
      VerifiedForSendingStatus: identity.isVerified,
      DkimAttributes: simSesDkimAttributes(identity),
    };
  }

  /**
   * Read one identity, how far its verification has got, and what it was
   * configured with.
   *
   * The DKIM, MAIL FROM, configuration set and tag settings are read straight
   * back from what created the identity. This is where a test finds out that
   * the identity a stack deployed is the one the stack described.
   */
  getEmailIdentity(
    command: SimGetEmailIdentityCommand,
    options?: SimSesRequestOptions,
  ): SimGetEmailIdentityCommandOutput {
    const emailIdentity = requiredSimSesIdentityName(
      command.input.EmailIdentity,
    );

    this.#authorizer.authorizeIdentity(
      "ses:GetEmailIdentity",
      emailIdentity,
      options?.caller,
    );

    const identity = this.#identities.require(emailIdentity);

    return { $metadata: {}, ...simSesIdentityDetails(identity) };
  }

  /**
   * List the identities in this scope, in the order they were created.
   *
   * Real SES gives this action no resource type at all, so it authorizes
   * against `*`: a policy scoped to identity ARNs allows no listing, however
   * broadly those ARNs are written.
   */
  listEmailIdentities(
    command: SimListEmailIdentitiesCommand,
    options?: SimSesRequestOptions,
  ): SimListEmailIdentitiesCommandOutput {
    this.#authorizer.authorizeNoResource(
      "ses:ListEmailIdentities",
      options?.caller,
    );

    const page = new SimSesPage({
      listed: this.#identities.all,
      pageSize: command.input.PageSize,
      nextToken: command.input.NextToken,
    });

    return {
      $metadata: {},
      EmailIdentities: page.items.map((identity) => identityInfo(identity)),
      NextToken: page.nextToken,
    };
  }

  /**
   * Remove an identity, refusing one that is not there.
   */
  deleteEmailIdentity(
    command: SimDeleteEmailIdentityCommand,
    options?: SimSesRequestOptions,
  ): SimDeleteEmailIdentityCommandOutput {
    const emailIdentity = requiredSimSesIdentityName(
      command.input.EmailIdentity,
    );

    this.#authorizer.authorizeIdentity(
      "ses:DeleteEmailIdentity",
      emailIdentity,
      options?.caller,
    );

    this.#identities.require(emailIdentity);
    this.#identities.delete(emailIdentity);

    return { $metadata: {} };
  }
}

/**
 * What ListEmailIdentities reports about one identity.
 */
function identityInfo(identity: SimSesIdentity): SimSesIdentityInfo {
  return {
    IdentityType: identity.identityType,
    IdentityName: identity.emailIdentity,
    SendingEnabled: identity.isVerified,
    VerificationStatus: identity.verificationStatus,
  };
}
