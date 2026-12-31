import type { SimSesSentEmail } from "../email/sim-ses-sent-email.js";

/**
 * The industry's harmless stand-in for a virus, which SES treats as a real one.
 *
 * It is held in two halves, because antivirus software on the machine running
 * this would otherwise report the file it is written in.
 *
 * https://docs.aws.amazon.com/ses/latest/dg/send-an-email-from-console.html
 */
const testVirus = [
  String.raw`X5O!P%@AP[4\PZX54(P^)7CC)7}$`,
  "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*",
].join("");

/**
 * Whether the virus scan SES gives every message would turn this one away.
 *
 * The EICAR test file is the only virus known here.
 */
export function carriesSimSesTestVirus(email: SimSesSentEmail): boolean {
  return email.attachments.some((attachment) =>
    Buffer.from(attachment.rawContent).includes(testVirus),
  );
}
