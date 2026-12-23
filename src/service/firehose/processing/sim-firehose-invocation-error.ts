import { SimIamAccessDenied } from "../../iam/error/sim-iam.error.js";
import type { SimFirehoseProcessingError } from "./sim-firehose-transform-error.js";

const errorsByName: ReadonlyMap<string, SimFirehoseProcessingError> = new Map([
  [
    "ResourceNotFoundException",
    {
      errorCode: "Lambda.ResourceNotFound",
      errorMessage:
        "The specified Lambda function does not exist. Use a different " +
        "function that does exist.",
    },
  ],
  [
    "TooManyRequestsException",
    {
      errorCode: "Lambda.InvokeLimitExceeded",
      errorMessage:
        "The Lambda concurrent execution limit is exceeded. Increase the " +
        "concurrent execution limit.",
    },
  ],
]);

/**
 * How Firehose reports an invocation that never reached the handler.
 *
 * Anything this does not recognise keeps its own message, since the message is
 * all there is to say what went wrong in the simulation.
 */
export function simFirehoseInvocationError(
  error: unknown,
): SimFirehoseProcessingError {
  if (error instanceof SimIamAccessDenied) {
    return {
      errorCode: "Lambda.InvokeAccessDenied",
      errorMessage:
        "Access was denied. Ensure that the access policy allows access to " +
        "the Lambda function.",
    };
  }

  const { name, message } =
    error instanceof Error ? error : { name: "", message: String(error) };

  return (
    errorsByName.get(name) ?? {
      errorCode: "Lambda.InternalServerError",
      errorMessage: message,
    }
  );
}
