import type { SimCognitoUserPoolClient } from "../client/sim-cognito-user-pool-client.js";
import type { SimCognitoUserPool } from "../sim-cognito-user-pool.js";
import {
  simCognitoTokenEventVersion,
  simCognitoTriggerOrigin,
} from "./sim-cognito-trigger-event.js";
import { SimCognitoTriggerOccasion } from "./sim-cognito-trigger-occasion.js";

/**
 * The user name real Cognito reports on an event no user is part of.
 */
const machineUsername = "ClientCredentials";

/**
 * An application asking for an access token of its own.
 */
export interface SimCognitoMachineTokenRequest {
  readonly pool: SimCognitoUserPool;
  readonly client: SimCognitoUserPoolClient;
  readonly scopes: readonly string[];
  readonly clientMetadata?: Readonly<Record<string, string>> | undefined;
}

/**
 * The event a `V3_0` token trigger is sent for an application's own token.
 *
 * There is no user in it. The attributes are empty and the group configuration
 * is null, as they are on real Cognito.
 */
export function simCognitoMachineTokenEvent(
  request: SimCognitoMachineTokenRequest,
): object {
  return {
    version: simCognitoTokenEventVersion(request.pool),
    triggerSource:
      SimCognitoTriggerOccasion.clientCredentialsTokenGeneration.source,
    ...simCognitoTriggerOrigin(request.pool, request.client),
    userName: machineUsername,
    request: {
      userAttributes: {},
      groupConfiguration: null,
      scopes: [...request.scopes],
      ...(request.clientMetadata !== undefined && {
        clientMetadata: { ...request.clientMetadata },
      }),
    },
    response: { claimsAndScopeOverrideDetails: null },
  };
}
