import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import { isRecord } from "../../../../util/type-guard/record.js";

/**
 * The type of the first action a listener or rule Resource declares that signs
 * a user in, if it declares one.
 *
 * Real ALB has `authenticate-cognito` and `authenticate-oidc`, and nothing here
 * performs either exchange.
 */
export function simCfnElbV2AuthenticateAction(
  properties: SimCfnTemplateValueRecord,
): string | undefined {
  const actions = properties["DefaultActions"] ?? properties["Actions"];

  if (!Array.isArray(actions)) {
    return undefined;
  }

  return actions
    .filter((action) => isRecord(action))
    .map(({ Type: type }) => type)
    .find(
      (type): type is string =>
        typeof type === "string" && type.startsWith("authenticate-"),
    );
}

/**
 * Refuse a Resource whose actions sign a user in, in the words that make sim
 * CloudFormation skip it and carry on with the stack.
 *
 * The whole listener or rule is left out, because creating it with the
 * remaining actions would forward requests a real load balancer would have
 * stopped to authenticate.
 */
export function assertSimCfnElbV2ActionsSimulated(
  resourceTypeName: string,
  properties: SimCfnTemplateValueRecord,
): void {
  const type = simCfnElbV2AuthenticateAction(properties);

  if (type !== undefined) {
    throw new Error(
      `Unsupported sim ELBv2 CloudFormation Resource ${resourceTypeName} with ` +
        `an ${type} action`,
    );
  }
}
