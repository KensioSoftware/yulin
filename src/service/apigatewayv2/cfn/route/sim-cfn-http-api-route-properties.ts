import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimCreateRouteCommandInput } from "../../command/route/route.command.js";
import { simCfnHttpApiRouteScopes } from "./sim-cfn-http-api-route-scopes.js";
import { SimCfnApiGatewayV2PropertyParser } from "../sim-cfn-api-gateway-v2-property-parser.js";

/**
 * The AWS::ApiGatewayV2::Route properties this simulation deploys.
 */
const simulatedProperties = [
  "ApiId",
  "RouteKey",
  "Target",
  "AuthorizationType",
  "AuthorizerId",
  "AuthorizationScopes",
];

/**
 * The properties read for a WebSocket API route as well. CreateRoute refuses a
 * route that requires an API key, and the Resource is skipped. Serving it
 * without the key would open it to every client.
 */
const simulatedWebSocketProperties = [
  ...simulatedProperties,
  "ApiKeyRequired",
  "RouteResponseSelectionExpression",
];

interface SimCfnHttpApiRoutePropertiesProperties {
  readonly resource: SimCfnResource;
  readonly properties: SimCfnTemplateValueRecord;
  /** Whether the route is on a WebSocket API. */
  readonly webSocket: boolean;
}

/**
 * Reads AWS::ApiGatewayV2::Route CloudFormation properties into the CreateRoute
 * input the route creator needs.
 */
export class SimCfnHttpApiRouteProperties {
  private readonly resource: SimCfnResource;
  private readonly properties: SimCfnTemplateValueRecord;
  private readonly webSocket: boolean;
  private readonly propertyParser: SimCfnApiGatewayV2PropertyParser;

  constructor(properties: SimCfnHttpApiRoutePropertiesProperties) {
    this.resource = properties.resource;
    this.properties = properties.properties;
    this.webSocket = properties.webSocket;
    this.propertyParser = new SimCfnApiGatewayV2PropertyParser({
      resourceType: "AWS::ApiGatewayV2::Route",
      simulated: this.webSocket
        ? simulatedWebSocketProperties
        : simulatedProperties,
    });

    this.propertyParser.ignoreUnsimulated(this.resource, this.properties);
  }

  /**
   * The API this route belongs to, which a template reaches with a `Ref` on
   * its AWS::ApiGatewayV2::Api.
   */
  apiId(): string {
    return this.propertyParser.requiredString(
      this.resource,
      this.properties["ApiId"],
      "ApiId",
    );
  }

  /**
   * The CreateRoute input this Resource asks for.
   *
   * The target arrives as the `integrations/<integration-id>` string CDK
   * builds with `Fn::Join`, which is also the only form the command takes, so
   * it is passed straight through. `AuthorizationType` and `AuthorizerId` are
   * passed through too, so an authorization type that is not simulated, and an
   * authorizer id naming nothing on the API, are both refused by CreateRoute
   * with the reason it refuses them.
   */
  createRouteInput(): SimCreateRouteCommandInput {
    const authorizationType = this.propertyParser.optionalString(
      this.resource,
      this.properties["AuthorizationType"],
      "AuthorizationType",
    );

    return {
      ApiId: this.apiId(),
      RouteKey: this.propertyParser.optionalString(
        this.resource,
        this.properties["RouteKey"],
        "RouteKey",
      ),
      Target: this.propertyParser.optionalString(
        this.resource,
        this.properties["Target"],
        "Target",
      ),
      AuthorizationType: authorizationType,
      AuthorizerId: this.propertyParser.optionalString(
        this.resource,
        this.properties["AuthorizerId"],
        "AuthorizerId",
      ),
      AuthorizationScopes: simCfnHttpApiRouteScopes(
        this.resource,
        authorizationType,
        this.propertyParser.optionalStringList(
          this.resource,
          this.properties["AuthorizationScopes"],
          "AuthorizationScopes",
        ),
      ),
      ...(this.requiresApiKey() && { ApiKeyRequired: true }),
      ...(this.webSocket && {
        RouteResponseSelectionExpression: this.propertyParser.optionalString(
          this.resource,
          this.properties["RouteResponseSelectionExpression"],
          "RouteResponseSelectionExpression",
        ),
      }),
    };
  }

  private requiresApiKey(): boolean {
    return (
      this.webSocket &&
      this.propertyParser.optionalBoolean(
        this.resource,
        this.properties["ApiKeyRequired"],
        "ApiKeyRequired",
      ) === true
    );
  }
}
