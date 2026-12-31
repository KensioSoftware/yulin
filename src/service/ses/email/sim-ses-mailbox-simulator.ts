import {
  isSimSesIdentityName,
  simSesIdentityDomain,
} from "../identity/sim-ses-identity-name.js";
import { simSesBareAddress } from "./sim-ses-address.js";

const mailboxSimulatorDomain = "simulator.amazonses.com";

/**
 * What the SES mailbox simulator does with a message.
 */
export type SimSesMailboxScenario =
  | "success"
  | "bounce"
  | "ooto"
  | "complaint"
  | "suppressionlist";

const scenarios: ReadonlySet<string> = new Set<SimSesMailboxScenario>([
  "success",
  "bounce",
  "ooto",
  "complaint",
  "suppressionlist",
]);

/**
 * Whether an address belongs to the mailbox simulator, which can be mailed from
 * the sandbox and does not count towards the daily quota.
 *
 * https://docs.aws.amazon.com/ses/latest/dg/send-an-email-from-console.html
 */
export function isSimSesMailboxSimulator(address: string): boolean {
  const bareAddress = simSesBareAddress(address);

  return (
    bareAddress.includes("@") &&
    isSimSesIdentityName(bareAddress) &&
    simSesIdentityDomain(bareAddress) === mailboxSimulatorDomain
  );
}

/**
 * What becomes of a message sent to an address.
 *
 * An address outside the mailbox simulator accepts it. So does one inside it
 * that names no scenario. A label after a `+` is ignored.
 */
export function simSesMailboxScenario(address: string): SimSesMailboxScenario {
  if (!isSimSesMailboxSimulator(address)) {
    return "success";
  }

  const [localPart = ""] = simSesBareAddress(address).split("@", 1);
  const [mailbox = ""] = localPart.toLowerCase().split("+", 1);

  return isScenario(mailbox) ? mailbox : "success";
}

function isScenario(mailbox: string): mailbox is SimSesMailboxScenario {
  return scenarios.has(mailbox);
}
