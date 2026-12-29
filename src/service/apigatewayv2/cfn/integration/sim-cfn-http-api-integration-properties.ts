import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimCreateIntegrationCommandInput } from "../../command/integration/integration.command.js";
import {
  isSimCfnHttpProxyIntegration,
  simCfnHttpApiIntegrationPropertyNames,
} from "./sim-cfn-http-api-integration-property-names.js";
import { refuseSimCfnIntegrationSubtype } from "./sim-cfn-http-api-integration-subtype.js";
import { SimCfnApiGatewayV2PropertyParser } from "../sim-cfn-api-gateway-v2-property-parser.js";

interface SimCfnHttpApiIntegrationPropertiesProperties {
  readonly resource: SimCfnResource;
  readonly properties: SimCfnTemplateValueRecord;
}

/**
 * Reads AWS::ApiGatewayV2::Integration CloudFormation properties into the
 * CreateIntegration input the integration creator needs.
 */
export class SimCfnHttpApiIntegrationProperties {
  private readonly resource: SimCfnResource;
  private readonly properties: SimCfnTemplateValueRecord;
  private readonly propertyParser: SimCfnApiGatewayV2PropertyParser;

  constructor(properties: SimCfnHttpApiIntegrationPropertiesProperties) {
    this.resource = properties.resource;
    this.properties = properties.properties;
    this.propertyParser = new SimCfnApiGatewayV2PropertyParser({
      resourceType: "AWS::ApiGatewayV2::Integration",
      simulated: simCfnHttpApiIntegrationPropertyNames(this.properties),
    });

    this.propertyParser.ignoreUnsimulated(this.resource, this.properties);
  }

  /**
   * The API this integration belongs to, which a template reaches with a `Ref`
   * on its AWS::ApiGatewayV2::Api.
   */
  apiId(): string {
    return this.propertyParser.requiredString(
      this.resource,
      this.properties["ApiId"],
      "ApiId",
    );
  }

  /**
   * The CreateIntegration input this Resource asks for.
   *
   * Everything but the API id is passed through as the template wrote it, so
   * an absent, unsimulated integration type, payload format or integration URI
   * is refused by CreateIntegration with the reason it is refused rather than
   * as a shape complaint here. That includes the two URI forms a template may
   * write, which the integration model reads.
   *
   * An `IntegrationSubtype` is the exception. It makes the integration one that
   * calls an AWS service, and an integration created without it would be a
   * Lambda one naming no function.
   */
  createIntegrationInput(): SimCreateIntegrationCommandInput {
    refuseSimCfnIntegrationSubtype(this.optional("IntegrationSubtype"));

    return {
      ApiId: this.apiId(),
      IntegrationType: this.optional("IntegrationType"),
      IntegrationUri: this.optional("IntegrationUri"),
      PayloadFormatVersion: this.optional("PayloadFormatVersion"),
      Description: this.optional("Description"),
      ...(isSimCfnHttpProxyIntegration(this.properties) &&
        this.httpProxyInput()),
    };
  }

  /**
   * The options only an `HTTP_PROXY` integration takes. A `ConnectionType` of
   * `VPC_LINK` reaches CreateIntegration, which refuses it as unsimulated, and
   * the Resource is skipped.
   */
  private httpProxyInput(): SimCreateIntegrationCommandInput {
    return {
      IntegrationMethod: this.optional("IntegrationMethod"),
      ConnectionType: this.optional("ConnectionType"),
    };
  }

  private optional(name: string): string | undefined {
    return this.propertyParser.optionalString(
      this.resource,
      new Map(Object.entries(this.properties)).get(name),
      name,
    );
  }
}
