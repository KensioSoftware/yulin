import type {
  SimPayload1Event,
  SimPayload1Identity,
  SimPayload1RequestContext,
} from "../../../../serve/payload-1/sim-payload-1-event.type.js";

/**
 * What the route's authorizer knows about the caller.
 *
 * `claims` and `scopes` are a JWT authorizer's, and are `null` on a route with
 * no authorizer of its own. A Lambda authorizer's `principalId` and the
 * members of its context are in the block directly.
 */
export interface SimHttpApiPayload1Authorizer {
  claims?: Record<string, string> | null;
  scopes?: string[] | null;
  principalId?: string;
  [contextKey: string]: unknown;
}

/**
 * Who made the request. An HTTP API has no API keys, and its event leaves out
 * the two fields a REST API reports them in.
 */
export type SimHttpApiPayload1Identity = Omit<
  SimPayload1Identity,
  "apiKey" | "apiKeyId"
>;

export interface SimHttpApiPayload1RequestContext extends Omit<
  SimPayload1RequestContext,
  "authorizer" | "identity" | "resourceId"
> {
  authorizer: SimHttpApiPayload1Authorizer;
  identity: SimHttpApiPayload1Identity;
  /** Always `null`. An HTTP API has routes where a REST API has resources. */
  resourceId: null;
}

/**
 * The payload format 1.0 event an HTTP API invokes an integration with.
 *
 * It is close to the event a REST API sends. This one states its `version`,
 * and always carries an `authorizer` block.
 */
export interface SimHttpApiPayload1Event extends Omit<
  SimPayload1Event,
  "requestContext"
> {
  version: "1.0";
  requestContext: SimHttpApiPayload1RequestContext;
}
