import type {
  SimCfnResource,
  SimCloudFormationResourceCreateContext,
} from "../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValue } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import { SimApiGatewayV2Unsimulated } from "../error/sim-api-gateway-v2.error.js";
import type { SimApiGatewayV2 } from "../sim-api-gateway-v2.js";
import { SimApiGatewayV2CfnResourceFactory } from "./sim-cfn-api-gateway-v2-resource-factory.js";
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
      this.#requireNoWebSocketApi(properties["ApiId"]);

      return await super.create(resourceTypeName, resource, context);
    } catch (error) {
      if (!(error instanceof SimApiGatewayV2Unsimulated)) {
        throw error;
      }

      throw new Error(
        `Unsupported sim API Gateway v2 CloudFormation Resource ` +
          `${resourceTypeName} ${resource.logicalId}: ${error.message}`,
        { cause: error },
      );
    }
  }

  /**
   * Refuse a Resource on a WebSocket API that a command made. No template
   * deploys a part of one here.
   */
  #requireNoWebSocketApi(apiId: SimCfnTemplateValue | undefined): void {
    if (
      typeof apiId === "string" &&
      this.#apiGatewayV2.findWebSocketApi(apiId) !== undefined
    ) {
      throw new SimApiGatewayV2Unsimulated(
        `its ApiId is ${apiId}, and WebSocket APIs are not simulated in a ` +
          `CloudFormation template`,
      );
    }
  }
}
