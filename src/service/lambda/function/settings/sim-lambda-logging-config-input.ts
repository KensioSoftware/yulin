import {
  simLambdaAppLogLevels,
  type SimLambdaLoggingConfigChange,
  type SimLambdaLoggingConfigInput,
  simLambdaSystemLogLevels,
} from "./sim-lambda-logging-config.js";
import {
  requireLambdaEnum,
  requireLambdaLength,
  requireLambdaPattern,
} from "./sim-lambda-validated-member.js";

/**
 * Validate the `LoggingConfig` of a request.
 */
export function requireLambdaLoggingConfig(
  input: SimLambdaLoggingConfigInput | undefined,
): SimLambdaLoggingConfigChange | undefined {
  if (input === undefined) {
    return undefined;
  }

  requireLambdaLength("loggingConfig.logGroup", input.LogGroup, 512);
  requireLambdaPattern(
    "loggingConfig.logGroup",
    input.LogGroup,
    /^[.\-_/#A-Za-z0-9]+$/,
  );

  return {
    logFormat: requireLambdaEnum("loggingConfig.logFormat", input.LogFormat, [
      "JSON",
      "Text",
    ]),
    logGroupName: input.LogGroup,
    applicationLogLevel: requireLambdaEnum(
      "loggingConfig.applicationLogLevel",
      input.ApplicationLogLevel,
      simLambdaAppLogLevels,
    ),
    systemLogLevel: requireLambdaEnum(
      "loggingConfig.systemLogLevel",
      input.SystemLogLevel,
      simLambdaSystemLogLevels,
    ),
  };
}
