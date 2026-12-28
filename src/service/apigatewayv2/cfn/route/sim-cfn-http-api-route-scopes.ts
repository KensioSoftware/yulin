import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";

/**
 * The scopes a route is created with, recorded and left out on a route they
 * restrict nothing on. AWS applies them to a JWT route only.
 */
export function simCfnHttpApiRouteScopes(
  resource: SimCfnResource,
  authorizationType: string | undefined,
  scopes: string[] | undefined,
): string[] | undefined {
  if (
    scopes === undefined ||
    (authorizationType !== "AWS_IAM" && authorizationType !== "CUSTOM")
  ) {
    return scopes;
  }

  resource.ignoreProperty(
    "AuthorizationScopes",
    `AWS::ApiGatewayV2::Route property AuthorizationScopes restricts nothing ` +
      `on a route with AuthorizationType ${authorizationType}, so the route ` +
      `is created without it`,
  );

  return undefined;
}
