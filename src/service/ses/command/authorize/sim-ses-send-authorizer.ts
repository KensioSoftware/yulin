import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimAwsResolvedCaller } from "../../../aws/caller/sim-aws-caller-resolver.js";
import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import type { SimIamConditions } from "../../../iam/tag/sim-iam-tag-conditions.js";
import type { SimSesAccount } from "../../account/sim-ses-account.js";
import {
  simSesBareAddress,
  simSesDisplayName,
} from "../../email/sim-ses-address.js";
import { isSimSesMailboxSimulator } from "../../email/sim-ses-mailbox-simulator.js";
import type { SimSesIdentityStore } from "../../identity/sim-ses-identity-store.js";
import {
  simSesConfigurationSetArn,
  simSesIdentityArn,
  simSesTemplateArn,
} from "../../sim-ses-arn.js";
import type { SimSesAuthorizer } from "./sim-ses-authorizer.js";

interface SimSesSendAuthorizerProperties {
  readonly authorizer: SimSesAuthorizer;
  readonly identities: SimSesIdentityStore;
  readonly account: SimSesAccount;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * The IAM action of a send, which follows from the content it carries.
 *
 * https://docs.aws.amazon.com/service-authorization/latest/reference/list_amazonses.html
 */
export type SimSesSendAction =
  | "ses:SendEmail"
  | "ses:SendRawEmail"
  | "ses:SendTemplatedEmail"
  | "ses:SendBulkTemplatedEmail";

/**
 * What IAM is asked about one send.
 */
export interface SimSesAuthorizedSend {
  readonly action: SimSesSendAction;
  readonly fromEmailAddress: string;
  readonly recipients: readonly string[];
  readonly configurationSetName: string | undefined;
  readonly templateName: string | undefined;
  readonly feedbackForwardingEmailAddress: string | undefined;
}

/**
 * Applies simulated IAM authorization to a send.
 *
 * A send needs its action on every resource it uses. Those are the identity it
 * is sent from, the configuration set it goes through (an identity's default
 * one included) and the stored template it renders. In the sandbox they are the
 * recipients' identities as well.
 *
 * https://docs.aws.amazon.com/ses/latest/dg/control-user-access.html
 */
export class SimSesSendAuthorizer {
  readonly #authorizer: SimSesAuthorizer;
  readonly #identities: SimSesIdentityStore;
  readonly #account: SimSesAccount;
  readonly #accountRegionScope: SimAwsAccountRegionScope;

  constructor(properties: SimSesSendAuthorizerProperties) {
    this.#authorizer = properties.authorizer;
    this.#identities = properties.identities;
    this.#account = properties.account;
    this.#accountRegionScope = properties.accountRegionScope;
  }

  /**
   * Ensure the caller may make this send, and say who they are.
   */
  authorize(
    send: SimSesAuthorizedSend,
    caller?: SimAwsCaller,
  ): SimAwsResolvedCaller {
    const conditions = sendConditions(send);
    const resolved = this.#authorizer.authorizeResource(
      send.action,
      this.identityArn(send.fromEmailAddress),
      caller,
      conditions,
    );

    for (const resource of this.otherResources(send)) {
      this.#authorizer.authorizeResource(
        send.action,
        resource,
        caller,
        conditions,
      );
    }

    return resolved;
  }

  private otherResources(send: SimSesAuthorizedSend): ReadonlySet<string> {
    const resources = new Set<string>();

    if (send.configurationSetName !== undefined) {
      resources.add(
        simSesConfigurationSetArn(
          this.#accountRegionScope,
          send.configurationSetName,
        ),
      );
    }

    if (send.templateName !== undefined) {
      resources.add(
        simSesTemplateArn(this.#accountRegionScope, send.templateName),
      );
    }

    if (this.#account.isInSandbox) {
      for (const recipient of send.recipients) {
        if (!isSimSesMailboxSimulator(recipient)) {
          resources.add(this.identityArn(recipient));
        }
      }
    }

    return resources;
  }

  private identityArn(address: string): string {
    return simSesIdentityArn(
      this.#accountRegionScope,
      this.#identities.covering(simSesBareAddress(address)),
    );
  }
}

/**
 * The SES condition keys of a send. A key the request gives no value for is
 * left out.
 */
function sendConditions(send: SimSesAuthorizedSend): SimIamConditions {
  const displayName = simSesDisplayName(send.fromEmailAddress);
  const feedbackAddress = send.feedbackForwardingEmailAddress;

  return {
    "ses:ApiVersion": "2",
    "ses:FromAddress": simSesBareAddress(send.fromEmailAddress),
    "ses:Recipients": send.recipients.map((address) =>
      simSesBareAddress(address),
    ),
    ...(displayName !== undefined && { "ses:FromDisplayName": displayName }),
    ...(feedbackAddress !== undefined && {
      "ses:FeedbackAddress": feedbackAddress,
    }),
  };
}
