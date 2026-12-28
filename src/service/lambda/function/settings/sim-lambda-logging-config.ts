import { SimLambdaInvalidParameterValueException } from "../../error/sim-lambda.error.js";
import { simLambdaLogGroupName } from "../logging/sim-lambda-log-stream-name.js";
export const simLambdaAppLogLevels = [
  "TRACE",
  "DEBUG",
  "INFO",
  "WARN",
  "ERROR",
  "FATAL",
] as const;

export const simLambdaSystemLogLevels = ["DEBUG", "INFO", "WARN"] as const;

/** How detailed a line of function output is, most detailed first. */
export type SimLambdaAppLogLevel = (typeof simLambdaAppLogLevels)[number];

/** How detailed a line the Lambda service writes is, most detailed first. */
export type SimLambdaSystemLogLevel = (typeof simLambdaSystemLogLevels)[number];

/**
 * Minimal structural `LoggingConfig`, as CreateFunction takes one and as a
 * function's configuration reports one.
 */
export interface SimLambdaLoggingConfigInput {
  readonly LogFormat?: string | undefined;
  readonly LogGroup?: string | undefined;
  readonly ApplicationLogLevel?: string | undefined;
  readonly SystemLogLevel?: string | undefined;
}

/**
 * The part of a function's logging a request states.
 */
export interface SimLambdaLoggingConfigChange {
  readonly logFormat?: "JSON" | "Text" | undefined;
  readonly logGroupName?: string | undefined;
  readonly applicationLogLevel?: SimLambdaAppLogLevel | undefined;
  readonly systemLogLevel?: SimLambdaSystemLogLevel | undefined;
}

/**
 * Where a function's log lines go, and in what form.
 *
 * The two levels filter JSON logs alone, so a function logging plain text has
 * neither.
 */
export interface SimLambdaLoggingConfig {
  readonly logGroupName: string;
  readonly json?:
    | {
        readonly applicationLogLevel: SimLambdaAppLogLevel;
        readonly systemLogLevel: SimLambdaSystemLogLevel;
      }
    | undefined;
}

/**
 * The logging a function has before a request states any: plain text, in the
 * log group named after the function.
 */
export function simLambdaDefaultLogging(
  functionName: string,
): SimLambdaLoggingConfig {
  return { logGroupName: simLambdaLogGroupName(functionName) };
}

/**
 * The logging a function has once a request's changes are applied to what it
 * had.
 *
 * A function moved to JSON logs at `INFO` until it is given levels. Levels
 * stated for a function logging plain text are refused, because real Lambda
 * filters JSON logs alone.
 */
export function simLambdaChangedLogging(
  current: SimLambdaLoggingConfig,
  change: SimLambdaLoggingConfigChange | undefined,
): SimLambdaLoggingConfig {
  if (change === undefined) {
    return current;
  }

  const { applicationLogLevel, systemLogLevel } = change;
  const logGroupName = change.logGroupName ?? current.logGroupName;
  const logFormat =
    change.logFormat ?? (current.json === undefined ? "Text" : "JSON");

  if (logFormat === "JSON") {
    return {
      logGroupName,
      json: {
        applicationLogLevel:
          applicationLogLevel ?? current.json?.applicationLogLevel ?? "INFO",
        systemLogLevel:
          systemLogLevel ?? current.json?.systemLogLevel ?? "INFO",
      },
    };
  }

  if (applicationLogLevel !== undefined || systemLogLevel !== undefined) {
    throw new SimLambdaInvalidParameterValueException(
      "ApplicationLogLevel and SystemLogLevel can only be set when LogFormat " +
        "is JSON.",
    );
  }

  return { logGroupName };
}

/**
 * The `LoggingConfig` a function's configuration reports.
 */
export function simLambdaLoggingConfigOutput(
  logging: SimLambdaLoggingConfig,
): SimLambdaLoggingConfigInput {
  const { logGroupName, json } = logging;

  return json === undefined
    ? { LogFormat: "Text", LogGroup: logGroupName }
    : {
        LogFormat: "JSON",
        ApplicationLogLevel: json.applicationLogLevel,
        SystemLogLevel: json.systemLogLevel,
        LogGroup: logGroupName,
      };
}
