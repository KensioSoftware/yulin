import {
  SimSnsInvalidParameterException,
  SimSnsUnsimulatedInputException,
} from "../error/sim-sns.error.js";

/**
 * Delivery to an SQS queue.
 *
 * A queue is what SNS is most often put in front of, and it is a protocol with
 * no confirmation step: real SNS confirms an `sqs` subscription itself, so
 * `Subscribe` answers with a subscription ARN rather than `pending
 * confirmation`.
 */
export const simSnsSqsProtocol = "sqs";

/**
 * Delivery by invoking a Lambda function.
 *
 * Real SNS confirms this one itself too, so a `lambda` subscription is
 * confirmed as soon as it exists. The function is invoked asynchronously with
 * an event carrying the published message.
 */
export const simSnsLambdaProtocol = "lambda";

/**
 * Delivery by texting a phone number.
 *
 * Real SNS confirms this one itself as well, since the number is the endpoint
 * and there is nothing to confirm. The endpoint is an E.164 phone number rather
 * than an ARN, and a message reaching it is recorded as a sent SMS rather than
 * handed to a carrier.
 */
export const simSnsSmsProtocol = "sms";

/**
 * A protocol a simulated subscription can be created with.
 */
export type SimSnsSubscriptionProtocol =
  | typeof simSnsSqsProtocol
  | typeof simSnsLambdaProtocol
  | typeof simSnsSmsProtocol;

/**
 * The protocols whose delivery leaves simulated SNS.
 *
 * A queue and a function are other simulated services, only reachable through
 * `SimAws`, so where they deliver is supplied to `SimSns` from outside. An SMS
 * goes nowhere but simulated SNS's own record, which is why `sms` is not one of
 * these.
 */
export type SimSnsOutwardProtocol =
  | typeof simSnsSqsProtocol
  | typeof simSnsLambdaProtocol;

/**
 * Every protocol delivery is simulated over.
 *
 * A Subscribe request's protocol is read against this set. The refusal for a
 * protocol that is missing writes each of them out itself, so the order here
 * changes nothing.
 */
const simulatedProtocols = [
  simSnsSqsProtocol,
  simSnsLambdaProtocol,
  simSnsSmsProtocol,
] as const;

/**
 * The protocols real SNS has that this simulation does not deliver over.
 *
 * Each is refused by name with the reason, rather than accepted and never
 * delivered to. A subscription that exists and receives nothing is worse than
 * no subscription at all: the test that made it would be asserting against
 * silence.
 */
const unsimulatedProtocols = new Map<string, string>([
  ["http", "Delivery over HTTP would leave the simulation."],
  ["https", "Delivery over HTTPS would leave the simulation."],
  ["email", "Sending email is not simulated."],
  ["email-json", "Sending email is not simulated."],
  [
    "application",
    "Mobile application endpoints and push notifications are not simulated.",
  ],
  ["firehose", "Amazon Data Firehose is not simulated."],
]);

/**
 * Why a protocol real SNS has is missing here, or nothing for any other
 * protocol.
 */
export function simSnsUnsimulatedProtocolReason(
  protocol: string,
): string | undefined {
  const reason = unsimulatedProtocols.get(protocol);

  return reason === undefined
    ? undefined
    : `The ${protocol} subscription protocol is not simulated. ${reason}`;
}

/**
 * Read the protocol a Subscribe request names, refusing one that delivers
 * nowhere.
 *
 * Real SNS refuses a protocol it does not have with
 * `InvalidParameterException`, and that is what a misspelling gets here. A
 * protocol real SNS does have and this simulation does not is refused with the
 * reason it is missing, so the message points at the simulator rather than at
 * the request.
 */
export function requireSimSnsProtocol(
  value: string | undefined,
): SimSnsSubscriptionProtocol {
  const simulated = simulatedProtocols.find((protocol) => protocol === value);

  if (simulated !== undefined) {
    return simulated;
  }

  const named = value ?? "(none)";
  const reason = simSnsUnsimulatedProtocolReason(named);

  if (reason !== undefined) {
    throw new SimSnsUnsimulatedInputException(
      `${reason} ` +
        `Subscribe with the ${simSnsSqsProtocol}, ${simSnsLambdaProtocol} or ` +
        `${simSnsSmsProtocol} protocol instead.`,
    );
  }

  throw new SimSnsInvalidParameterException(
    `Invalid parameter: Protocol Reason: ${named} is not a subscription ` +
      `protocol`,
  );
}
