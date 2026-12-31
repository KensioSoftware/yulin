import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type {
  SimCfnTemplateValue,
  SimCfnTemplateValueRecord,
} from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimPutParameterCommandInput } from "../../command/parameter/parameter.command.js";
import { simSsmIsJavaOnlyPattern } from "../../parameter/validation/sim-ssm-allowed-pattern.js";
import { simSsmUnsimulatedDataTypes } from "../../parameter/validation/sim-ssm-data-type-check.js";
import { simCfnSsmGeneratedParameterName } from "./sim-cfn-ssm-generated-parameter-name.js";

interface SimCfnSsmParameterPropertiesProperties {
  readonly resource: SimCfnResource;
  readonly properties: SimCfnTemplateValueRecord;
}

/**
 * Reads AWS::SSM::Parameter CloudFormation properties into the shape
 * PutParameter takes.
 *
 * Everything this reads is handed to PutParameter rather than applied here,
 * so what Parameter Store refuses is refused in one place. The one
 * rule that belongs here is the type: real CloudFormation refuses
 * `SecureString` for this Resource type whatever Parameter Store itself
 * supports, so the refusal is a property of the Resource rather than of the
 * simulation.
 */
export class SimCfnSsmParameterProperties {
  private readonly resource: SimCfnResource;
  private readonly properties: SimCfnTemplateValueRecord;

  constructor(properties: SimCfnSsmParameterPropertiesProperties) {
    this.resource = properties.resource;
    this.properties = properties.properties;
  }

  /**
   * The parameter name.
   *
   * An unnamed parameter is named after the stack and the logical ID, as
   * CloudFormation names one.
   */
  name(): string {
    return this.named("Name") ?? simCfnSsmGeneratedParameterName(this.resource);
  }

  /**
   * Everything PutParameter writes a version from, besides the name.
   */
  written(): Omit<SimPutParameterCommandInput, "Name"> {
    return {
      Type: this.type(),
      Value: this.value(),
      Description: this.named("Description"),
      Tier: this.named("Tier"),
      AllowedPattern: this.allowedPattern(),
      DataType: this.dataType(),
      Policies: this.named("Policies"),
    };
  }

  /**
   * The parameter Tags, which this Resource type carries as a map of names
   * to values. A CDK app calling `Tags.of(app).add(...)` tags every parameter
   * in it.
   */
  tags(): { Key: string; Value: string }[] | undefined {
    const tags = this.properties["Tags"];

    if (tags === undefined) {
      return undefined;
    }

    if (typeof tags !== "object" || tags === null || Array.isArray(tags)) {
      throw this.propertyError("Tags must be an object");
    }

    return Object.entries(tags).map(([Key, value]) => ({
      Key,
      Value: this.stringValue(value, `Tags.${Key}`),
    }));
  }

  /**
   * The parameter type.
   *
   * Required, as it is on real CloudFormation, and never `SecureString`.
   */
  private type(): string {
    const type = this.named("Type");

    if (type === undefined) {
      throw this.propertyError("Type is required");
    }

    if (type === "SecureString") {
      throw this.propertyError(
        "Type SecureString is not supported. Real CloudFormation refuses to " +
          "create a SecureString parameter from a template, because the " +
          "plaintext value would sit in the template, so a stack has to " +
          "reference a parameter created another way",
      );
    }

    return type;
  }

  /**
   * The value the parameter's first version holds.
   */
  private value(): string {
    const value = this.named("Value");

    if (value === undefined) {
      throw this.propertyError("Value is required");
    }

    return value;
  }

  /**
   * The pattern the value has to match.
   *
   * One in Java syntax that JavaScript lacks is recorded as ignored, and the
   * parameter is deployed without it.
   */
  private allowedPattern(): string | undefined {
    const pattern = this.named("AllowedPattern");

    if (pattern === undefined || !simSsmIsJavaOnlyPattern(pattern)) {
      return pattern;
    }

    this.resource.ignoreProperty(
      "AllowedPattern",
      `${pattern} uses Java regular expression syntax, which is not simulated`,
    );

    return undefined;
  }

  /**
   * The parameter DataType.
   *
   * One that Parameter Store validates against another service is recorded as
   * ignored, and the parameter is deployed as plain text.
   */
  private dataType(): string | undefined {
    const dataType = this.named("DataType");

    if (dataType === undefined || !simSsmUnsimulatedDataTypes.has(dataType)) {
      return dataType;
    }

    this.resource.ignoreProperty(
      "DataType",
      `${dataType} is validated against another service, which is not simulated`,
    );

    return undefined;
  }

  private named(name: string): string | undefined {
    // oxlint-disable-next-line security/detect-object-injection
    const value = this.properties[name];

    if (value === undefined) {
      return undefined;
    }

    return this.stringValue(value, name);
  }

  private stringValue(
    value: SimCfnTemplateValue | undefined,
    name: string,
  ): string {
    if (typeof value !== "string") {
      throw this.propertyError(`${name} must be a string`);
    }

    return value;
  }

  private propertyError(reason: string): Error {
    return new Error(
      `Invalid AWS::SSM::Parameter Resource ${this.resource.logicalId}: ${reason}`,
    );
  }
}
