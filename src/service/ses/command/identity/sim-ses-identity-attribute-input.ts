import {
  SimSesBadRequestException,
  SimSesUnsupportedOperationException,
} from "../../error/sim-ses.error.js";
import {
  isSimSesIdentityName,
  simSesIdentityDomain,
} from "../../identity/sim-ses-identity-name.js";
import type {
  SimSesDkimSettings,
  SimSesMailFromBehaviour,
  SimSesMailFromSettings,
} from "../../identity/sim-ses-identity-settings.js";
import type { SimSesIdentity } from "../../identity/sim-ses-identity.js";
import type {
  SimPutEmailIdentityDkimSigningAttributesCommandInput,
  SimPutEmailIdentityMailFromAttributesCommand,
} from "./identity-attributes.command.js";

const behaviours: ReadonlySet<string> = new Set<SimSesMailFromBehaviour>([
  "USE_DEFAULT_VALUE",
  "REJECT_MESSAGE",
]);

const signingKeyLengths: ReadonlySet<string> = new Set([
  "RSA_1024_BIT",
  "RSA_2048_BIT",
]);

/**
 * The length of the next Easy DKIM key, refusing one SES does not make.
 */
export function readSimSesSigningKeyLength(
  length: string | undefined,
): string | undefined {
  if (length !== undefined && !signingKeyLengths.has(length)) {
    throw new SimSesBadRequestException(
      `1 validation error detected: Value '${length}' at ` +
        `'signingAttributes.nextSigningKeyLength' failed to satisfy ` +
        `constraint: Member must satisfy enum value set: ` +
        `[${[...signingKeyLengths].join(", ")}]`,
    );
  }

  return length;
}

/**
 * How an identity signs from now on. Setting it turns signing on.
 */
export function readSimSesDkimSigning(
  input: SimPutEmailIdentityDkimSigningAttributesCommandInput,
): SimSesDkimSettings {
  const origin = input.SigningAttributesOrigin;
  const attributes = input.SigningAttributes;

  if (origin === "AWS_SES") {
    return {
      signingEnabled: true,
      signingOrigin: "AWS_SES",
      nextSigningKeyLength: readSimSesSigningKeyLength(
        attributes?.NextSigningKeyLength,
      ),
    };
  }

  if (origin !== "EXTERNAL") {
    throw new SimSesUnsupportedOperationException(
      `Signing with the DKIM key of another Region is not simulated. ` +
        `SigningAttributesOrigin <${origin ?? ""}> is refused, and AWS_SES ` +
        `and EXTERNAL are accepted.`,
    );
  }

  if (
    attributes?.DomainSigningSelector === undefined ||
    attributes.DomainSigningPrivateKey === undefined
  ) {
    throw new SimSesBadRequestException(
      "SigningAttributes needs DomainSigningSelector and " +
        "DomainSigningPrivateKey when SigningAttributesOrigin is EXTERNAL.",
    );
  }

  return {
    signingEnabled: true,
    signingOrigin: "EXTERNAL",
    domainSigningSelector: attributes.DomainSigningSelector,
  };
}

/**
 * The custom MAIL FROM domain of an identity, or nothing where the request
 * takes it away.
 *
 * https://docs.aws.amazon.com/ses/latest/dg/mail-from.html
 */
export function readSimSesMailFrom(
  input: SimPutEmailIdentityMailFromAttributesCommand["input"],
  identity: SimSesIdentity,
): SimSesMailFromSettings | undefined {
  const mailFromDomain = input.MailFromDomain;
  const behaviour = input.BehaviorOnMxFailure ?? "USE_DEFAULT_VALUE";

  if (!isBehaviour(behaviour)) {
    throw new SimSesBadRequestException(
      `1 validation error detected: Value '${behaviour}' at ` +
        `'behaviorOnMxFailure' failed to satisfy constraint: Member must ` +
        `satisfy enum value set: [${[...behaviours].join(", ")}]`,
    );
  }

  if (mailFromDomain === undefined || mailFromDomain === "") {
    return undefined;
  }

  const domain = simSesIdentityDomain(identity.emailIdentity);

  if (
    mailFromDomain.includes("@") ||
    !isSimSesIdentityName(mailFromDomain) ||
    !mailFromDomain.toLowerCase().endsWith(`.${domain}`)
  ) {
    throw new SimSesBadRequestException(
      `Provided MAIL-FROM domain <${mailFromDomain}> is not subdomain of ` +
        `the domain of the identity <${identity.emailIdentity}>.`,
    );
  }

  return { mailFromDomain, behaviourOnMxFailure: behaviour };
}

function isBehaviour(value: string): value is SimSesMailFromBehaviour {
  return behaviours.has(value);
}
