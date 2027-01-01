import { isRecord } from "../../../../util/type-guard/record.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import { isSimParametersSecretsLayer } from "../../function/extension/sim-parameters-secrets-layer.js";
import type { SimLambdaFunctionSettingsInput } from "../../function/settings/sim-lambda-function-settings.js";
import { SimCfnLambdaPropertyParser } from "./sim-cfn-lambda-property-parser.js";

/**
 * The layers of a template function that the simulation runs, which is the AWS
 * Parameters and Secrets Lambda extension alone. The function is created
 * without the rest.
 */
function simCfnLambdaSimulatedLayers(
  resource: SimCfnResource,
  properties: SimCfnTemplateValueRecord,
): readonly string[] {
  return [properties["Layers"]]
    .flat()
    .filter((layer) =>
      isSimParametersSecretsLayer(
        layer,
        resource.accountRegionScope.regionName,
      ),
    );
}

/**
 * Parses the AWS::Lambda::Function properties holding a function's storage,
 * layer, logging and tracing settings.
 *
 * Only the shape is checked here. The values are CreateFunction's to refuse.
 */
export class SimCfnLambdaFunctionSettingsParser {
  private readonly propertyParser = new SimCfnLambdaPropertyParser();

  parse(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
  ): SimLambdaFunctionSettingsInput {
    const storage = this.section(resource, properties, "EphemeralStorage");
    const logging = this.section(resource, properties, "LoggingConfig");
    const tracing = this.section(resource, properties, "TracingConfig");
    const text = (
      section: SimCfnTemplateValueRecord,
      label: string,
    ): string | undefined =>
      this.propertyParser.optionalString(
        resource,
        section[label.slice(label.indexOf(".") + 1)],
        label,
      );

    return {
      EphemeralStorage: storage && {
        Size: this.propertyParser.optionalNumber(
          resource,
          storage["Size"],
          "EphemeralStorage.Size",
        ),
      },
      Layers: simCfnLambdaSimulatedLayers(resource, properties),
      LoggingConfig: logging && {
        LogFormat: text(logging, "LoggingConfig.LogFormat"),
        LogGroup: text(logging, "LoggingConfig.LogGroup"),
        ApplicationLogLevel: text(logging, "LoggingConfig.ApplicationLogLevel"),
        SystemLogLevel: text(logging, "LoggingConfig.SystemLogLevel"),
      },
      TracingConfig: tracing && {
        Mode: this.tracingMode(resource, text(tracing, "TracingConfig.Mode")),
      },
    };
  }

  /**
   * The tracing mode, leaving out the `Disabled` a SAM function's `Tracing` can
   * take from a parameter. SAM reads that as stating no `TracingConfig`.
   */
  private tracingMode(
    resource: SimCfnResource,
    mode: string | undefined,
  ): string | undefined {
    if (mode !== "Disabled") {
      return mode;
    }

    resource.ignoreProperty(
      "TracingConfig.Mode",
      "Disabled is a SAM Tracing value. The function has the default mode, " +
        "PassThrough.",
    );

    return undefined;
  }

  private section(
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    name: string,
  ): SimCfnTemplateValueRecord | undefined {
    // oxlint-disable-next-line security/detect-object-injection -- one of this parser's own property names.
    const value = properties[name];

    if (value === undefined) {
      return undefined;
    }

    if (!isRecord(value)) {
      throw this.propertyParser.invalidPropertyError(
        resource,
        name,
        "an object",
      );
    }

    return value;
  }
}
