import type { SimLambdaConsoleMethod } from "../sim-lambda-output-sink.js";
import { isRecord } from "../../../../../util/type-guard/record.js";
import {
  type SimLambdaAppLogLevel,
  simLambdaAppLogLevels,
} from "../../settings/sim-lambda-logging-config.js";

/**
 * Whether a line at one level is detailed enough to be left out by a filter
 * set at another.
 */
export function simLambdaLogLevelPasses(
  level: SimLambdaAppLogLevel,
  minimum: SimLambdaAppLogLevel,
): boolean {
  return (
    simLambdaAppLogLevels.indexOf(level) >=
    simLambdaAppLogLevels.indexOf(minimum)
  );
}

/**
 * The level of a line written straight to a standard stream, as a logging
 * library writes one.
 *
 * Lambda takes the level from a JSON object that has both a `level` and an RFC
 * 3339 `timestamp`. Every other line counts as `INFO`.
 */
function simLambdaRawLineLevel(line: string): SimLambdaAppLogLevel {
  const record = jsonRecord(line);

  const level = record?.["level"];

  if (typeof level !== "string" || !isTimestamp(record?.["timestamp"])) {
    return "INFO";
  }

  const named = level.toUpperCase();

  return simLambdaAppLogLevels.find((known) => known === named) ?? "INFO";
}

function jsonRecord(line: string): Record<string, unknown> | undefined {
  if (!line.trimStart().startsWith("{")) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(line) as unknown;

    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function isTimestamp(value: unknown): boolean {
  return (
    typeof value === "string" &&
    /^\d{4}-\d\d-\d\dt\d\d:\d\d:\d\d[\d+.:z\-]+$/iv.test(value) &&
    !Number.isNaN(Date.parse(value))
  );
}

const consoleLevels: Readonly<
  Record<SimLambdaConsoleMethod, SimLambdaAppLogLevel>
> = {
  trace: "TRACE",
  debug: "DEBUG",
  log: "INFO",
  info: "INFO",
  warn: "WARN",
  error: "ERROR",
};

/** The level a console call is recorded at. */
export function simLambdaConsoleLevel(
  method: SimLambdaConsoleMethod,
): SimLambdaAppLogLevel {
  // oxlint-disable-next-line security/detect-object-injection -- one of the runtime's own fixed method names.
  return consoleLevels[method];
}

/** The lines written straight to a standard stream that a level lets through. */
export function simLambdaPassingLines(
  lines: readonly string[],
  minimum: SimLambdaAppLogLevel,
): readonly string[] {
  return lines.filter((line) =>
    simLambdaLogLevelPasses(simLambdaRawLineLevel(line), minimum),
  );
}
