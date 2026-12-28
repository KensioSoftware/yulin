/**
 * An Error of this realm standing for one a vm sandbox threw, with the name,
 * message and stack it had there.
 */
class SimLambdaSandboxError extends Error {
  constructor(thrown: Error) {
    super(thrown.message, { cause: thrown });

    // A thrown object need not be an error, so it may have neither.
    const { name, stack } = thrown as Partial<Error>;
    this.name = typeof name === "string" ? name : "Error";

    if (typeof stack === "string") {
      this.stack = stack;
    }
  }
}

/**
 * The Error a handler failed with, whether it threw it or passed it to its
 * callback.
 *
 * Zip code runs in a vm sandbox with its own realm, so the Error it throws is
 * not an instance of this realm's Error. A thrown value carrying a string
 * message is rebuilt as an Error of this realm, with the name, message and
 * stack the handler gave it, and the value it threw as the cause.
 */
export function simLambdaRejectedError(error: unknown): Error {
  if (error instanceof Error) {
    return error;
  }

  if (
    typeof error !== "object" ||
    error === null ||
    typeof (error as Error).message !== "string"
  ) {
    return new Error(String(error));
  }

  return new SimLambdaSandboxError(error as Error);
}

/**
 * The value the handler threw, for a log line describing it by its own class
 * and members.
 */
export function simLambdaThrownValue(error: unknown): unknown {
  return error instanceof SimLambdaSandboxError ? error.cause : error;
}
