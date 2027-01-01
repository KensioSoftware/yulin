import type { SimLambdaArchitecture } from "./sim-lambda-architecture.js";
import {
  type SimLambdaLoggingConfig,
  type SimLambdaLoggingConfigChange,
  type SimLambdaLoggingConfigInput,
  simLambdaChangedLogging,
  simLambdaDefaultLogging,
  simLambdaLoggingConfigOutput,
} from "./sim-lambda-logging-config.js";
import { requireLambdaLayers } from "./sim-lambda-layers.js";
import { requireLambdaLoggingConfig } from "./sim-lambda-logging-config-input.js";
import {
  requireLambdaEnum,
  requireLambdaInteger,
} from "./sim-lambda-validated-member.js";

/** What a function's code was uploaded as. */
export type SimLambdaPackageType = "Image" | "Zip";

type SimLambdaTracingMode = "Active" | "PassThrough";

/**
 * Minimal structural inputs of the settings a request states as objects of
 * their own.
 */
export interface SimLambdaFunctionSettingsInput {
  readonly EphemeralStorage?:
    | { readonly Size?: number | undefined }
    | undefined;
  readonly Layers?: readonly string[] | undefined;
  readonly LoggingConfig?: SimLambdaLoggingConfigInput | undefined;
  readonly TracingConfig?: { readonly Mode?: string | undefined } | undefined;
}

/**
 * The settings a request changes. One left out keeps the value it has.
 */
export interface SimLambdaFunctionSettingsChange {
  readonly ephemeralStorageMb?: number | undefined;
  readonly layerArns?: readonly string[] | undefined;
  readonly logging?: SimLambdaLoggingConfigChange | undefined;
  readonly tracingMode?: SimLambdaTracingMode | undefined;
}

/**
 * A function's storage, layer, tracing and logging settings.
 *
 * Handlers share the host's temporary directory and nothing records a trace,
 * so storage and tracing are reported and change nothing about a run. Logging
 * decides where the function's output goes, and a layer adds an extension.
 */
export interface SimLambdaFunctionSettings {
  readonly architecture: SimLambdaArchitecture;
  readonly packageType: SimLambdaPackageType;
  readonly ephemeralStorageMb: number;
  readonly layerArns: readonly string[];
  readonly tracingMode: SimLambdaTracingMode;
  readonly logging: SimLambdaLoggingConfig;
}

/**
 * Validate the settings a request states.
 */
export function requireLambdaFunctionSettings(
  input: SimLambdaFunctionSettingsInput,
  regionName: string,
): SimLambdaFunctionSettingsChange {
  const ephemeralStorageMb = input.EphemeralStorage?.Size;

  requireLambdaInteger("ephemeralStorage.size", ephemeralStorageMb, {
    minimum: 512,
    maximum: 10_240,
  });

  return {
    ephemeralStorageMb,
    layerArns: requireLambdaLayers(input.Layers, regionName),
    logging: requireLambdaLoggingConfig(input.LoggingConfig),
    tracingMode: requireLambdaEnum(
      "tracingConfig.mode",
      input.TracingConfig?.Mode,
      ["Active", "PassThrough"],
    ),
  };
}

/**
 * The settings of a function whose creation stated none.
 */
export function simLambdaDefaultSettings(
  functionName: string,
): SimLambdaFunctionSettings {
  return {
    architecture: "x86_64",
    packageType: "Zip",
    ephemeralStorageMb: 512,
    layerArns: [],
    tracingMode: "PassThrough",
    logging: simLambdaDefaultLogging(functionName),
  };
}

/**
 * The settings a function has once a request's changes are applied.
 */
export function simLambdaChangedSettings(
  current: SimLambdaFunctionSettings,
  change: SimLambdaFunctionSettingsChange | undefined,
): SimLambdaFunctionSettings {
  return {
    ...current,
    ephemeralStorageMb:
      change?.ephemeralStorageMb ?? current.ephemeralStorageMb,
    layerArns: change?.layerArns ?? current.layerArns,
    tracingMode: change?.tracingMode ?? current.tracingMode,
    logging: simLambdaChangedLogging(current.logging, change?.logging),
  };
}

/**
 * The settings as a function's configuration reports them. `Layers` is absent
 * from a function that has none.
 */
export function simLambdaSettingsOutput(settings: SimLambdaFunctionSettings): {
  readonly PackageType: SimLambdaPackageType;
  readonly Architectures: SimLambdaArchitecture[];
  readonly EphemeralStorage: { readonly Size: number };
  readonly TracingConfig: { readonly Mode: SimLambdaTracingMode };
  readonly LoggingConfig: SimLambdaLoggingConfigInput;
  readonly Layers?: { readonly Arn: string }[];
} {
  return {
    PackageType: settings.packageType,
    Architectures: [settings.architecture],
    EphemeralStorage: { Size: settings.ephemeralStorageMb },
    TracingConfig: { Mode: settings.tracingMode },
    LoggingConfig: simLambdaLoggingConfigOutput(settings.logging),
    ...(settings.layerArns.length > 0 && {
      Layers: settings.layerArns.map((Arn) => ({ Arn })),
    }),
  };
}
