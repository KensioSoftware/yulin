import { SimSesUnsupportedOperationException } from "../../error/sim-ses.error.js";

/**
 * What a send can ask for that is not simulated.
 */
export interface SimSesUnsimulatedSendInput {
  readonly FromEmailAddressIdentityArn?: string | undefined;
  readonly FeedbackForwardingEmailAddressIdentityArn?: string | undefined;
  readonly ListManagementOptions?: object | undefined;
  readonly ConfigurationOverrides?: object | undefined;
  readonly EndpointId?: string | undefined;
  readonly TenantName?: string | undefined;
}

const unsimulated: ReadonlyMap<string, string> = new Map([
  ["FromEmailAddressIdentityArn", "Sending authorization is"],
  ["FeedbackForwardingEmailAddressIdentityArn", "Sending authorization is"],
  ["ListManagementOptions", "Contact lists are"],
  ["ConfigurationOverrides", "Overriding a configuration set for a send is"],
  ["EndpointId", "Multi-region endpoints are"],
  ["TenantName", "Tenants are"],
]);

/**
 * Refuse the inputs of a send that are not simulated, by name.
 *
 * Each of these changes who a message is sent as, whether it is sent or how it
 * is reported on. Dropping one would let a send pass here and behave
 * differently in an account.
 */
export function refuseUnsimulatedSendInput(
  operation: "SendBulkEmail" | "SendEmail",
  input: SimSesUnsimulatedSendInput,
): void {
  for (const [member, value] of Object.entries(input)) {
    const reason = unsimulated.get(member);

    if (value !== undefined && reason !== undefined) {
      throw new SimSesUnsupportedOperationException(
        `${reason} not simulated. ${operation} refuses ${member}.`,
      );
    }
  }
}
