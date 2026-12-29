import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import { SimApiGatewayV2BadRequest } from "../error/sim-api-gateway-v2.error.js";
import { SimHttpApiAuthorizerStore } from "./authorizer/sim-http-api-authorizer-store.js";
import { SimHttpApiIntegrationStore } from "./integration/sim-http-api-integration-store.js";
import type { SimHttpApiRouteView } from "./route/sim-http-api-route-view.js";
import { simHttpApiHost, simHttpApiLogicalHost } from "./sim-http-api-host.js";
import type { SimHttpApiId } from "./sim-http-api-id.js";
import type {
  SimHttpApiProtocolType,
  SimHttpApiView,
} from "./sim-http-api-view.js";
import { SimHttpApiStageStore } from "./stage/sim-http-api-stage-store.js";

/**
 * What an API of either protocol is created with.
 */
export interface SimApiGatewayV2ApiProperties {
  readonly apiId: SimHttpApiId;
  readonly name: string;
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly createdDate: Date;
  readonly description?: string | undefined;
  readonly disableExecuteApiEndpoint?: boolean | undefined;
}

/**
 * The settings of either protocol that can change after an API is created. An
 * undefined member keeps the value the API has.
 */
export interface SimApiGatewayV2ApiSettings {
  readonly name: string | undefined;
  readonly description: string | undefined;
  readonly disableExecuteApiEndpoint: boolean | undefined;
}

/**
 * The part of a route store the commands read without knowing the protocol.
 */
interface SimApiGatewayV2Routes {
  list(): { view(): SimHttpApiRouteView }[];
  findByIntegrationId(integrationId: string): { readonly routeKey: string }[];
  remove(routeId: string): boolean;
}

/**
 * What an HTTP API and a WebSocket API have in common.
 *
 * Both are addressed by an id from the same registry, answer on an endpoint
 * hostname of the same shape, and own their authorizers, integrations and
 * stages. They differ in how a route is keyed and what reaches it.
 */
export abstract class SimApiGatewayV2Api {
  public abstract readonly protocolType: SimHttpApiProtocolType;
  public abstract readonly routes: SimApiGatewayV2Routes;

  public readonly apiId: SimHttpApiId;
  public readonly accountRegionScope: SimAwsAccountRegionScope;
  public readonly createdDate: Date;

  public readonly authorizers = new SimHttpApiAuthorizerStore();
  public readonly integrations = new SimHttpApiIntegrationStore();
  public readonly stages = new SimHttpApiStageStore();

  #name: string;
  #description: string | undefined;
  #disableExecuteApiEndpoint: boolean;

  protected constructor(properties: SimApiGatewayV2ApiProperties) {
    this.apiId = properties.apiId;
    this.#name = properties.name;
    this.accountRegionScope = properties.accountRegionScope;
    this.createdDate = properties.createdDate;
    this.#description = properties.description;
    this.#disableExecuteApiEndpoint =
      properties.disableExecuteApiEndpoint ?? false;
  }

  get name(): string {
    return this.#name;
  }

  get description(): string | undefined {
    return this.#description;
  }

  get disableExecuteApiEndpoint(): boolean {
    return this.#disableExecuteApiEndpoint;
  }

  /**
   * The hostname of the endpoint API Gateway generates for this API.
   */
  get hostname(): string {
    return simHttpApiHost({
      apiId: this.apiId,
      regionName: this.accountRegionScope.regionName,
    });
  }

  /**
   * The generated endpoint's hostname without the AWS domain, which is the
   * form a request arriving at the simulator carries.
   */
  get logicalHostname(): string {
    return simHttpApiLogicalHost({
      apiId: this.apiId,
      regionName: this.accountRegionScope.regionName,
    });
  }

  /**
   * The generated endpoint for this API, which is what `ApiEndpoint` reports.
   */
  abstract get apiEndpoint(): string;

  /**
   * Get the AWS-like view of this API.
   */
  abstract view(): SimHttpApiView;

  /**
   * Ensure no route still sends requests to an integration, which is what real
   * API Gateway requires before it will delete one.
   *
   * The refusal is the ordering constraint anything tearing an API down has to
   * respect: the routes come off first, then the integration behind them. It
   * lives here because the routes and the integrations are both this API's,
   * and the rule is about how they relate rather than about the command.
   */
  assertIntegrationDeletable(integrationId: string): void {
    const routing = this.routes.findByIntegrationId(integrationId);

    if (routing.length === 0) {
      return;
    }

    const routeKeys = routing.map((route) => route.routeKey).join(", ");

    throw new SimApiGatewayV2BadRequest(
      `Integration ${integrationId} on API ${this.apiId} cannot be deleted ` +
        `while it is the target of ${routeKeys}. Delete those routes first.`,
    );
  }

  /**
   * Change the settings either protocol has.
   */
  protected updateSettings(changes: SimApiGatewayV2ApiSettings): void {
    this.#name = changes.name ?? this.#name;
    this.#description = changes.description ?? this.#description;
    this.#disableExecuteApiEndpoint =
      changes.disableExecuteApiEndpoint ?? this.#disableExecuteApiEndpoint;
  }
}
