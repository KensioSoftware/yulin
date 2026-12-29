import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type {
  SimCreateApiCommandInput,
  SimImportApiCommandInput,
  SimUpdateApiCommandInput,
} from "../../command/api/api.command.js";
import { SimCfnApiGatewayV2PropertyParser } from "../sim-cfn-api-gateway-v2-property-parser.js";
import { simCfnHttpApiCorsConfiguration } from "./sim-cfn-http-api-cors-properties.js";
import { SimCfnHttpApiImportProperties } from "./sim-cfn-http-api-import-properties.js";
import { SimCfnHttpApiPropertyRules } from "./sim-cfn-http-api-property-rules.js";

/**
 * The AWS::ApiGatewayV2::Api properties this simulation deploys.
 *
 * `BodyS3Location`, `Tags`, and the `Target`/`RouteKey` quick-create shorthand
 * are all left out. A template carrying one has it recorded, and the API is
 * created without it.
 */
const simulatedProperties = [
  "Name",
  "ProtocolType",
  "Description",
  "DisableExecuteApiEndpoint",
  "CorsConfiguration",
  "Body",
  "FailOnWarnings",
];

/**
 * The properties a WebSocket API is created with as well. An HTTP API has one
 * fixed route selection expression.
 */
const simulatedWebSocketProperties = [
  ...simulatedProperties,
  "RouteSelectionExpression",
];

interface SimCfnHttpApiPropertiesProperties {
  readonly resource: SimCfnResource;
  readonly properties: SimCfnTemplateValueRecord;
}

/**
 * Reads AWS::ApiGatewayV2::Api CloudFormation properties into the CreateApi or
 * ImportApi input the API creator needs.
 *
 * A `Body` is the whole declaration of an API: its routes, its integrations
 * and its authorizers all come out of the document rather than out of sibling
 * Resources, so that half is read by SimCfnHttpApiImportProperties.
 */
export class SimCfnHttpApiProperties {
  private readonly resource: SimCfnResource;
  private readonly properties: SimCfnTemplateValueRecord;
  private readonly propertyParser: SimCfnApiGatewayV2PropertyParser;
  private readonly rules: SimCfnHttpApiPropertyRules;

  constructor(properties: SimCfnHttpApiPropertiesProperties) {
    this.resource = properties.resource;
    this.properties = properties.properties;
    this.propertyParser = new SimCfnApiGatewayV2PropertyParser({
      resourceType: "AWS::ApiGatewayV2::Api",
      simulated: this.webSocket()
        ? simulatedWebSocketProperties
        : simulatedProperties,
    });
    this.rules = new SimCfnHttpApiPropertyRules({
      resource: this.resource,
      properties: this.properties,
    });

    this.rules.requireNoResourcePolicy();
    this.propertyParser.ignoreUnsimulated(this.resource, this.properties);
  }

  /**
   * Whether this Resource declares the API as an OpenAPI document.
   */
  imported(): boolean {
    return this.properties["Body"] !== undefined;
  }

  /**
   * The ImportApi input this Resource asks for.
   */
  importApiInput(): SimImportApiCommandInput {
    return new SimCfnHttpApiImportProperties({
      resource: this.resource,
      properties: this.properties,
      propertyParser: this.propertyParser,
      rules: this.rules,
    }).importApiInput();
  }

  /**
   * The CreateApi input this Resource asks for.
   */
  createApiInput(): SimCreateApiCommandInput {
    this.rules.ignoreFailOnWarningsWithoutBody();

    return {
      Name: this.propertyParser.requiredString(
        this.resource,
        this.properties["Name"],
        "Name",
      ),
      ProtocolType: this.propertyParser.requiredString(
        this.resource,
        this.properties["ProtocolType"],
        "ProtocolType",
      ),
      ...(this.webSocket() && {
        RouteSelectionExpression: this.propertyParser.optionalString(
          this.resource,
          this.properties["RouteSelectionExpression"],
          "RouteSelectionExpression",
        ),
      }),
      ...this.settings(),
    };
  }

  /**
   * The UpdateApi input that finishes an imported API, or undefined for one
   * with nothing left to apply.
   *
   * `ImportApi` takes none of these properties, and AWS documents them as
   * usable beside a `Body`, so they are applied to the API once it exists.
   */
  updateImportedApiInput(apiId: string): SimUpdateApiCommandInput | undefined {
    const settings = this.settings();

    return Object.values(settings).every((value) => value === undefined)
      ? undefined
      : { ApiId: apiId, ...settings };
  }

  /**
   * The properties an API can be given when it is created or afterwards.
   */
  private settings(): Pick<
    SimUpdateApiCommandInput,
    "Description" | "DisableExecuteApiEndpoint" | "CorsConfiguration"
  > {
    return {
      Description: this.propertyParser.optionalString(
        this.resource,
        this.properties["Description"],
        "Description",
      ),
      DisableExecuteApiEndpoint: this.propertyParser.optionalBoolean(
        this.resource,
        this.properties["DisableExecuteApiEndpoint"],
        "DisableExecuteApiEndpoint",
      ),
      CorsConfiguration: simCfnHttpApiCorsConfiguration({
        resource: this.resource,
        properties: this.properties,
        propertyParser: this.propertyParser,
      }),
    };
  }

  /**
   * Whether this Resource declares a WebSocket API.
   */
  private webSocket(): boolean {
    return this.properties["ProtocolType"] === "WEBSOCKET";
  }
}
