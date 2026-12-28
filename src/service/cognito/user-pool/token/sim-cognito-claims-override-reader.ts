import { isRecord } from "../../../../util/type-guard/record.js";
import type { SimCognitoTokenTriggerVersion } from "../trigger/sim-cognito-token-trigger-config.js";
import { SimCognitoClaimsOverride } from "./sim-cognito-claims-override.js";
import { requireSimCognitoResponseObject } from "./sim-cognito-claims-override-values.js";
import {
  requireSimCognitoClaimValue,
  requireSimCognitoStringClaim,
} from "./sim-cognito-claim-value.js";
import { readSimCognitoGroupOverride } from "./sim-cognito-group-override.js";
import { readSimCognitoResponseClaims } from "./sim-cognito-response-claims.js";
import { readSimCognitoScopeChange } from "./sim-cognito-scope-change.js";

interface SimCognitoClaimsOverrideRequest {
  /** What the handler returned. */
  readonly returned: unknown;

  /** The event version the handler was sent, which decides what it can say. */
  readonly version: SimCognitoTokenTriggerVersion;

  /** The app client the tokens are for. */
  readonly clientId: string;
}

/**
 * Reads what a `PreTokenGeneration` handler wrote into its response.
 *
 * A V1_0 response carries `claimsOverrideDetails`. A V2_0 or V3_0 one carries
 * `claimsAndScopeOverrideDetails`, with a part for each token. Anything a
 * handler could write that this simulation would not act on is refused rather
 * than dropped, because a claim that quietly does not arrive is the failure a
 * test with a trigger in it is there to catch.
 */
export class SimCognitoClaimsOverrideReader {
  private static details(
    returned: unknown,
    field: string,
  ): Record<string, unknown> | undefined {
    if (!isRecord(returned) || !isRecord(returned["response"])) {
      return undefined;
    }

    const details = new Map(Object.entries(returned["response"])).get(field);

    if (details === undefined || details === null) {
      return undefined;
    }

    return requireSimCognitoResponseObject(details, field);
  }

  /**
   * The override the event a handler returned asks for.
   *
   * A handler that wrote nothing, and one that was never invoked because the
   * pool has no such trigger, both give an empty override.
   */
  read(request: SimCognitoClaimsOverrideRequest): SimCognitoClaimsOverride {
    return request.version === "V1_0"
      ? this.idTokenOverride(request)
      : this.bothTokensOverride(request);
  }

  private idTokenOverride(
    request: SimCognitoClaimsOverrideRequest,
  ): SimCognitoClaimsOverride {
    const details = SimCognitoClaimsOverrideReader.details(
      request.returned,
      "claimsOverrideDetails",
    );

    if (details === undefined) {
      return new SimCognitoClaimsOverride();
    }

    return new SimCognitoClaimsOverride({
      idToken: readSimCognitoResponseClaims(details, {
        token: "id",
        clientId: request.clientId,
        value: requireSimCognitoStringClaim,
      }),
      groups: readSimCognitoGroupOverride(details),
    });
  }

  private bothTokensOverride(
    request: SimCognitoClaimsOverrideRequest,
  ): SimCognitoClaimsOverride {
    const { clientId } = request;
    const details =
      SimCognitoClaimsOverrideReader.details(
        request.returned,
        "claimsAndScopeOverrideDetails",
      ) ?? {};
    const idToken = requireSimCognitoResponseObject(
      details["idTokenGeneration"] ?? {},
      "idTokenGeneration",
    );
    const accessToken = requireSimCognitoResponseObject(
      details["accessTokenGeneration"] ?? {},
      "accessTokenGeneration",
    );

    return new SimCognitoClaimsOverride({
      idToken: readSimCognitoResponseClaims(idToken, {
        token: "id",
        clientId,
        value: (claim, value) =>
          requireSimCognitoClaimValue(claim, value, "id"),
      }),
      accessToken: readSimCognitoResponseClaims(accessToken, {
        token: "access",
        clientId,
        value: (claim, value) =>
          requireSimCognitoClaimValue(claim, value, "access"),
      }),
      scopes: readSimCognitoScopeChange(accessToken),
      groups: readSimCognitoGroupOverride(details),
    });
  }
}
