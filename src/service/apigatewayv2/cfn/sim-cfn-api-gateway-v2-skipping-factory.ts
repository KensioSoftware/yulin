import type {
  SimCfnResource,
  SimCloudFormationResourceCreateContext,
} from "../../cloudformation/resource/sim-cfn-resource.js";
import { SimApiGatewayV2Unsimulated } from "../error/sim-api-gateway-v2.error.js";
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
  override async create(
    resourceTypeName: string,
    resource: SimCfnResource,
    context: SimCloudFormationResourceCreateContext,
  ): Promise<object | undefined> {
    try {
      requireNoSkippedReference(
        context.resolvedProperties ?? resource.properties,
        context.resources,
      );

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
}
