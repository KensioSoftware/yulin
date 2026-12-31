import {
  SimSesAccountSendingPausedException,
  SimSesBadRequestException,
  type SimSesError,
  SimSesMessageRejected,
  SimSesMissingConfigurationSetException,
  SimSesNotFoundException,
  SimSesSendingPausedException,
} from "../../error/sim-ses.error.js";
import type {
  SimSesBulkEmailEntryResult,
  SimSesBulkEmailStatus,
} from "./bulk-send.command.js";

type SimSesErrorClass = new (message: string) => SimSesError;

/**
 * The status an entry reports for each way a message is refused. A narrower
 * error comes before the one it extends.
 *
 * https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_BulkEmailEntryResult.html
 */
const statuses: readonly (readonly [
  SimSesErrorClass,
  SimSesBulkEmailStatus,
])[] = [
  [SimSesMessageRejected, "MESSAGE_REJECTED"],
  [SimSesMissingConfigurationSetException, "CONFIGURATION_SET_NOT_FOUND"],
  [SimSesNotFoundException, "TEMPLATE_NOT_FOUND"],
  [SimSesAccountSendingPausedException, "ACCOUNT_SENDING_PAUSED"],
  [SimSesSendingPausedException, "CONFIGURATION_SET_SENDING_PAUSED"],
  [SimSesBadRequestException, "INVALID_PARAMETER"],
];

/**
 * How an entry reports the error its message was refused with.
 *
 * An error SES has no status for is thrown again. That is this simulator
 * refusing something it does not model, and a status would hide it.
 */
export function simSesBulkFailure(error: unknown): SimSesBulkEmailEntryResult {
  for (const [errorClass, status] of statuses) {
    if (error instanceof errorClass) {
      return { Status: status, Error: error.message };
    }
  }

  throw error;
}
