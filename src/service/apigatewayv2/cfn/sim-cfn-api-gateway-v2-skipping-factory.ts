import type {
  SimCfnResource,
  SimCloudFormationResourceCreateContext,
} from "../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import { SimApiGatewayV2Unsimulated } from "../error/sim-api-gateway-v2.error.js";
import type { SimApiGatewayV2 } from "../sim-api-gateway-v2.js";
import { SimApiGatewayV2CfnResourceFactory } from "./sim-cfn-api-gateway-v2-resource-factory.js";
import { simWebSocketConnectRouteKey } from "../websocket/route/sim-web-socket-route.js";
import { simCfnWebSocketApi } from "./sim-cfn-api-lookup.js";
import { requireNoSkippedReference } from "./sim-cfn-http-api-skipped-reference.js";

/**
 * Creates simulated API Gateway v2 resources, skipping a Resource that asks for
 * something AWS does and this simulation does not.
 *
 * Sim CloudFormation reads the "Unsupported sim ... CloudFormation" wording as
 * a Resource to record on `stack.skippedResources` and step over. Any other
 * refusal is one AWS makes too, and fails the Stack.
 */
export class SimApiGatewayV2SkippingCfnResourceFactory extends SimApiGatewayV2CfnResourceFactory {
  readonly #apiGatewayV2: SimApiGatewayV2;

  constructor(properties: { readonly apiGatewayV2: SimApiGatewayV2 }) {
    super(properties);
    this.#apiGatewayV2 = properties.apiGatewayV2;
  }

  override async create(
    resourceTypeName: string,
    resource: SimCfnResource,
    context: SimCloudFormationResourceCreateContext,
  ): Promise<object | undefined> {
    const properties = context.resolvedProperties ?? resource.properties;

    try {
      requireNoSkippedReference(properties, context.resources);

      return await super.create(resourceTypeName, resource, context);
    } catch (error) {
      if (!(error instanceof SimApiGatewayV2Unsimulated)) {
        throw error;
      }

      this.#refuseClients(
        resourceTypeName,
        resource,
        properties,
        error.message,
      );

      throw new Error(
        `Unsupported sim API Gateway v2 CloudFormation Resource ` +
          `${resourceTypeName} ${resource.logicalId}: ${error.message}`,
        { cause: error },
      );
    }
  }

  /**
   * Refuse every client of a WebSocket API whose `$connect` route was skipped.
   *
   * An API with no `$connect` route accepts every client. The skipped route may
   * have been the one authorizing them.
   */
  #refuseClients(
    resourceTypeName: string,
    resource: SimCfnResource,
    properties: SimCfnTemplateValueRecord,
    reason: string,
  ): void {
    if (
      resourceTypeName === "Route" &&
      properties["RouteKey"] === simWebSocketConnectRouteKey
    ) {
      simCfnWebSocketApi(this.#apiGatewayV2, properties)?.refuseClients(
        `The $connect route ${resource.logicalId} was not deployed: ${reason}`,
      );
    }
  }
}
