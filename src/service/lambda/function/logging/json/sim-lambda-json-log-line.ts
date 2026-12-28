import { format } from "node:util";

import { SimLambdaRuntimeError } from "../../../error/sim-lambda-runtime.error.js";
import type { SimLambdaAppLogLevel } from "../../settings/sim-lambda-logging-config.js";

interface SimLambdaJsonLogLineProperties {
  readonly timestamp: Date;
  readonly level: SimLambdaAppLogLevel;
  readonly requestId: string | undefined;

  /** What the handler passed to the console. */
  readonly arguments: readonly unknown[];
}

/**
 * The line the Node.js runtime writes for one console call in JSON format.
 *
 * A single argument is kept as the value it is, so a logged object can be
 * queried by its own members. Several are formatted into one string the way
 * `console.log` prints them, and the first error among them is described
 * beside it. A single value JSON cannot hold, such as an object that refers to
 * itself, is formatted into a string as well.
 */
export function simLambdaJsonLogLine(
  properties: SimLambdaJsonLogLineProperties,
): string {
  const { timestamp, level, requestId, arguments: logged } = properties;
  const record = { timestamp: timestamp.toISOString(), level, requestId };

  if (logged.length === 1) {
    try {
      return JSON.stringify({ ...record, message: logged[0] }, describeErrors);
    } catch {
      return JSON.stringify({ ...record, message: format(logged[0]) });
    }
  }

  const error = logged.find((argument) => isError(argument));

  return JSON.stringify({
    ...record,
    message: format(...logged),
    ...(error !== undefined && errorMembers(error)),
  });
}

/**
 * Describe an error wherever one appears in a logged value. JSON.stringify
 * would otherwise write an error as an empty object.
 */
function describeErrors(_key: string, value: unknown): unknown {
  return isError(value) ? Object.assign({}, errorMembers(value), value) : value;
}

/**
 * How the runtime describes an error. An error the simulator raised for the
 * service, such as a timeout, carries its AWS error type as its name.
 */
function errorMembers(error: Error): {
  readonly errorType: string;
  readonly errorMessage: string;
  readonly stackTrace: readonly string[];
} {
  return {
    errorType:
      error instanceof SimLambdaRuntimeError
        ? error.name
        : error.constructor.name,
    errorMessage: error.message,
    stackTrace: (error.stack ?? "").split("\n"),
  };
}

/**
 * Whether a value is an error, including one made in a sandbox with an `Error`
 * constructor of its own.
 */
function isError(value: unknown): value is Error {
  return Error.isError(value);
}
