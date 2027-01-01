import type { SimAwsResolvedCaller } from "../../aws/caller/sim-aws-caller-resolver.js";
import { simSesBareAddress } from "../email/sim-ses-address.js";
import type { SimSesSentEmail } from "../email/sim-ses-sent-email.js";
import { simSesIdentityDomain } from "../identity/sim-ses-identity-name.js";
import type { SimSesEventTags } from "./sim-ses-sending-event.js";

/**
 * The tags of a message's events, which are the ones the sender gave it and
 * the ones SES adds to every message.
 *
 * SES also reports the caller's and its own IP addresses and TLS versions.
 * Nothing here has one, and those tags are left out.
 *
 * https://docs.aws.amazon.com/ses/latest/dg/monitor-using-event-publishing.html
 */
export function simSesEventTags(email: SimSesSentEmail): SimSesEventTags {
  const domain = simSesIdentityDomain(
    simSesBareAddress(email.fromEmailAddress),
  );

  return Object.fromEntries([
    ...autoTag("ses:configuration-set", email.configurationSetName),
    ...autoTag("ses:from-domain", domain),
    ...autoTag("ses:caller-identity", email.callerIdentity),
    ...email.emailTags.map(({ name, value }) => [name, [value]] as const),
  ]);
}

/**
 * What SES calls the IAM identity behind a caller, which is the name of the
 * user or role on its own.
 */
export function simSesCallerIdentity(
  caller: SimAwsResolvedCaller,
): string | undefined {
  const arn = caller.identityPolicyArn ?? caller.arn;

  return arn?.split(/[:/]/u).at(-1);
}

function autoTag(
  name: string,
  value: string | undefined,
): readonly (readonly [string, readonly string[]])[] {
  return value === undefined ? [] : [[name, [value]]];
}
