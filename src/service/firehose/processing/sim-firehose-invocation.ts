import type { SimFirehoseFunctions } from "./sim-firehose-functions.js";
import { simFirehoseInvocationError } from "./sim-firehose-invocation-error.js";
import type { SimFirehoseLambdaTransform } from "./sim-firehose-lambda-transform.js";
import type { SimFirehoseTransformEvent } from "./sim-firehose-transform-event.types.js";
import {
  simFirehoseFunctionError,
  type SimFirehoseProcessingError,
} from "./sim-firehose-transform-error.js";

/**
 * What the last attempt at an invocation came to.
 */
export interface SimFirehoseAttempt {
  readonly attempts: number;
  readonly payload?: Uint8Array | undefined;
  readonly error?: SimFirehoseProcessingError | undefined;

  /** What was thrown, for an invocation that did not reach the handler. */
  readonly cause?: unknown;
}

/**
 * Invoke a transformation function until it answers or there are no retries
 * left.
 */
export async function simFirehoseInvocation(
  functions: SimFirehoseFunctions,
  transform: SimFirehoseLambdaTransform,
  destinationRoleArn: string,
  event: SimFirehoseTransformEvent,
): Promise<SimFirehoseAttempt> {
  const command = {
    input: {
      FunctionName: transform.functionArn,
      Payload: new TextEncoder().encode(JSON.stringify(event)),
    },
  };
  const caller = transform.callerFor(destinationRoleArn);
  let last: SimFirehoseAttempt;
  let attempts = 0;

  do {
    attempts += 1;

    try {
      // oxlint-disable-next-line no-await-in-loop -- a retry follows the attempt it retries
      const answer = await functions.invoke(command, { caller });

      if (answer.FunctionError === undefined) {
        return { attempts, payload: answer.Payload };
      }

      const thrown = new TextDecoder().decode(answer.Payload);

      last = {
        attempts,
        error: simFirehoseFunctionError,
        cause: new Error(`${simFirehoseFunctionError.errorMessage} ${thrown}`),
      };
    } catch (error) {
      last = {
        attempts,
        error: simFirehoseInvocationError(error),
        cause: error,
      };
    }
  } while (attempts <= transform.retries);

  return last;
}
