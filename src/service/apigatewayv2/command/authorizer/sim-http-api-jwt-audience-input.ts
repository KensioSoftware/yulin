import { SimApiGatewayV2Unsimulated } from "../../error/sim-api-gateway-v2.error.js";

/**
 * The audiences a JWT authorizer accepts.
 *
 * AWS does not document what an authorizer with an empty audience list
 * accepts. Requiring one here may be stricter than AWS is, and it is the safe
 * direction to be stricter in: an authorizer that states its audiences cannot
 * quietly admit an app client nobody meant to admit.
 */
export function simHttpApiJwtAudience(
  audience: readonly string[] | undefined,
): readonly string[] {
  if (audience === undefined || audience.length === 0) {
    throw new SimApiGatewayV2Unsimulated(
      "CreateAuthorizer requires JwtConfiguration.Audience: what an " +
        "authorizer with no audience accepts is not documented by AWS, and " +
        "is not simulated",
    );
  }

  return [...audience];
}
