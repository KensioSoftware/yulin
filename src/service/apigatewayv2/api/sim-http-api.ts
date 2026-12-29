import { SimHttpApiAuthorizerStore } from "./authorizer/sim-http-api-authorizer-store.js";
import type { SimHttpApiCors } from "./cors/sim-http-api-cors.js";
import type { SimHttpApiJwtIssuerKeys } from "./authorizer/sim-http-api-jwt-issuer-keys.js";
import { SimHttpApiRouteStore } from "./route/sim-http-api-route-store.js";
import { SimHttpApiStageSelector } from "./stage/sim-http-api-stage-selector.js";
import {
  SimApiGatewayV2Api,
  type SimApiGatewayV2ApiProperties,
  type SimApiGatewayV2ApiSettings,
} from "./sim-api-gateway-v2-api.js";
import {
  type SimHttpApiMatch,
  SimHttpApiMatcher,
  type SimHttpApiStageRequest,
} from "./sim-http-api-match.js";
import type { SimHttpApiRequest } from "./sim-http-api-request.js";
import { simHttpApiView, type SimHttpApiView } from "./sim-http-api-view.js";

interface SimHttpApiProperties extends SimApiGatewayV2ApiProperties {
  readonly jwtIssuerKeys: SimHttpApiJwtIssuerKeys;
  readonly cors?: SimHttpApiCors | undefined;
}

/**
 * The parts of an API that can change after it is created. An undefined
 * member keeps the value the API has.
 */
interface SimHttpApiUpdate extends SimApiGatewayV2ApiSettings {
  readonly cors: SimHttpApiCors | undefined;
}

/**
 * A simulated API Gateway HTTP API.
 *
 * The API is the aggregate root for everything under it. Routes, integrations
 * and stages are all addressed by an ApiId on real AWS and cannot exist
 * without one, so they are owned here rather than kept in service-level maps
 * that would have to carry the ApiId around with them.
 */
export class SimHttpApi extends SimApiGatewayV2Api {
  public readonly protocolType = "HTTP";

  /**
   * The issuers this API's JWT authorizers can reach.
   *
   * An authorizer names an issuer by URL and verifies against the keys that
   * issuer publishes, so the API carries the one thing that turns a URL into
   * keys. It is here rather than on the service because a served request finds
   * the API and nothing else.
   */
  public readonly jwtIssuerKeys: SimHttpApiJwtIssuerKeys;

  public readonly authorizers = new SimHttpApiAuthorizerStore();
  public readonly routes = new SimHttpApiRouteStore();

  private readonly matcher = new SimHttpApiMatcher();

  #cors: SimHttpApiCors | undefined;

  constructor(properties: SimHttpApiProperties) {
    super(properties);
    this.jwtIssuerKeys = properties.jwtIssuerKeys;
    this.#cors = properties.cors;
  }

  /**
   * How this API answers cross-origin requests, or undefined for an API that
   * leaves CORS to its integrations.
   */
  get cors(): SimHttpApiCors | undefined {
    return this.#cors;
  }

  /**
   * The generated endpoint for this API, which is what `ApiEndpoint` reports.
   *
   * It has no trailing slash, as real API Gateway returns it, so appending a
   * path to it produces the URL of a request to the `$default` stage.
   */
  get apiEndpoint(): string {
    return `https://${this.hostname}`;
  }

  /**
   * Change this API, as UpdateApi does.
   */
  update(changes: SimHttpApiUpdate): void {
    this.updateSettings(changes);
    this.#cors = changes.cors ?? this.#cors;
  }

  /**
   * Leave CORS to this API's integrations again.
   */
  removeCors(): void {
    this.#cors = undefined;
  }

  /**
   * Whether this API has a stage serving a request, whatever its routes make
   * of it.
   */
  hasStageFor(request: SimHttpApiRequest): boolean {
    const selector = new SimHttpApiStageSelector();

    return selector.select(this.stages, request.segments) !== undefined;
  }

  /**
   * Find what should handle one request to this API.
   */
  match(request: SimHttpApiRequest): SimHttpApiMatch | undefined {
    return this.matcher.match(this, request);
  }

  /**
   * Find what should handle one request whose stage an API mapping already
   * named, which is how a request through a custom domain arrives.
   */
  matchInStage(request: SimHttpApiStageRequest): SimHttpApiMatch | undefined {
    return this.matcher.matchInStage(this, request);
  }

  /**
   * Get the AWS-like view of this API.
   */
  view(): SimHttpApiView {
    return simHttpApiView(this);
  }
}
