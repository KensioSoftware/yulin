import { SimCognitoGroupConfiguration } from "./sim-cognito-group-configuration.js";
import {
  refuseSimCognitoResponse,
  requireSimCognitoResponseObject,
  requireSimCognitoResponseStrings,
} from "./sim-cognito-claims-override-values.js";

/**
 * The groups and roles a handler asked the tokens to carry, or nothing when it
 * said nothing about groups and the user's own are to stand.
 *
 * What a handler writes replaces the whole configuration. A field it leaves
 * out is empty on the token, and a `groupOverrideDetails` that is empty or null
 * takes the claims off altogether, as it does on real Cognito. That is why the
 * key being present is what matters here.
 */
export function readSimCognitoGroupOverride(
  details: Record<string, unknown>,
): SimCognitoGroupConfiguration | undefined {
  if (!("groupOverrideDetails" in details)) {
    return undefined;
  }

  const group = requireSimCognitoResponseObject(
    details["groupOverrideDetails"] ?? {},
    "groupOverrideDetails",
  );

  return new SimCognitoGroupConfiguration({
    groups: requireSimCognitoResponseStrings(
      group["groupsToOverride"],
      "groupsToOverride",
    ),
    roles: requireSimCognitoResponseStrings(
      group["iamRolesToOverride"],
      "iamRolesToOverride",
    ),
    preferredRole: readPreferredRole(group["preferredRole"]),
  });
}

function readPreferredRole(value: unknown = ""): string | undefined {
  if (value === null) {
    return undefined;
  }

  if (typeof value !== "string") {
    refuseSimCognitoResponse("a preferredRole that is not a string.");
  }

  return value === "" ? undefined : value;
}
