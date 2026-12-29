import type { SimCfnResource } from "../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";
import { SimApiGatewayV2Unsimulated } from "../error/sim-api-gateway-v2.error.js";

/**
 * The properties an API Gateway v2 Resource names another one with. A route's
 * `Target` carries its integration behind a prefix.
 */
const referringProperties = [
  "ApiId",
  "AuthorizerId",
  "DomainName",
  "RouteId",
  "Stage",
  "Target",
];

const targetPrefix = "integrations/";

/**
 * The attributes whose value is the id the Resource's `Ref` gives.
 */
const idAttribute = /\.(?:ApiId|AuthorizerId|IntegrationId|RouteId)$/u;

/**
 * Refuse a Resource that names one the deployment skipped.
 *
 * A `Ref` to a skipped Resource resolves to its logical ID, and the command
 * creating this Resource would answer that nothing has that id. An `Fn::GetAtt`
 * resolves to the logical ID and the attribute name. Skipping this
 * Resource as well leaves out what cannot work and names the cause. A route
 * whose authorizer was skipped goes this way too, and is never served open.
 */
export function requireNoSkippedReference(
  properties: SimCfnTemplateValueRecord,
  resources: ReadonlyMap<string, SimCfnResource>,
): void {
  for (const name of referringProperties) {
    const value = Object.entries(properties).find(([key]) => key === name)?.[1];

    if (typeof value !== "string") {
      continue;
    }

    const skipped =
      resources.get(value.replace(targetPrefix, "").replace(idAttribute, "")) ??
      (name === "Stage" ? stageNamed(value, resources) : undefined);

    if (skipped?.skipped === true) {
      throw new SimApiGatewayV2Unsimulated(
        `its ${name} is ${skipped.logicalId}, which was skipped`,
      );
    }
  }
}

/**
 * The Stage Resource with a name, which is how an ApiMapping may write it.
 */
function stageNamed(
  stageName: string,
  resources: ReadonlyMap<string, SimCfnResource>,
): SimCfnResource | undefined {
  return resources
    .values()
    .find(
      (resource) =>
        resource.type === "AWS::ApiGatewayV2::Stage" &&
        resource.skipped &&
        resource.properties["StageName"] === stageName,
    );
}
