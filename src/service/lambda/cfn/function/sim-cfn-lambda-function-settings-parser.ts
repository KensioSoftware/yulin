import { isRecord } from "../../../../util/type-guard/record.js";
import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimLambdaFunctionSettingsInput } from "../../function/settings/sim-lambda-function-settings.js";
import { SimCfnLambdaPropertyParser } from "./sim-cfn-lambda-property-parser.js";

/**
 * Parses the AWS::Lambda::Function properties holding a function's storage,
 * logging and tracing settings.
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
      LoggingConfig: logging && {
        LogFormat: text(logging, "LoggingConfig.LogFormat"),
        LogGroup: text(logging, "LoggingConfig.LogGroup"),
        ApplicationLogLevel: text(logging, "LoggingConfig.ApplicationLogLevel"),
        SystemLogLevel: text(logging, "LoggingConfig.SystemLogLevel"),
      },
      TracingConfig: tracing && { Mode: text(tracing, "TracingConfig.Mode") },
    };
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
