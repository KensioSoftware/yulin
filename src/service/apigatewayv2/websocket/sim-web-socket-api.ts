import type { BackgroundScheduler } from "../../../util/background/background.js";
import {
  SimApiGatewayV2Api,
  type SimApiGatewayV2ApiProperties,
  type SimApiGatewayV2ApiSettings,
} from "../api/sim-api-gateway-v2-api.js";
import {
  simHttpApiView,
  type SimHttpApiView,
} from "../api/sim-http-api-view.js";
import type { SimHttpApiStage } from "../api/stage/sim-http-api-stage.js";
import { simRoute53LogicalHostname } from "../../route53/local-name/sim-route53-local-name.js";
import { SimWebSocketConnectionStore } from "./connection/sim-web-socket-connection-store.js";
import type { SimWebSocketRouteSelectionExpression } from "./route/sim-web-socket-route-selection-expression.js";
import { SimWebSocketRouteStore } from "./route/sim-web-socket-route-store.js";
import {
  simWebSocketDefaultRouteKey,
  type SimWebSocketRoute,
} from "./route/sim-web-socket-route.js";

interface SimWebSocketApiProperties extends SimApiGatewayV2ApiProperties {
  readonly scheduler: BackgroundScheduler;
  readonly routeSelectionExpression: SimWebSocketRouteSelectionExpression;
}

interface SimWebSocketApiUpdate extends SimApiGatewayV2ApiSettings {
  readonly routeSelectionExpression:
    | SimWebSocketRouteSelectionExpression
    | undefined;
}

/**
 * A simulated API Gateway WebSocket API.
 *
 * It owns its routes, integrations and stages as an HTTP API does, and the
 * connections open to it as well. A connection is addressed by its id under
 * the API that accepted it.
 */
export class SimWebSocketApi extends SimApiGatewayV2Api {
  public readonly protocolType = "WEBSOCKET";
  public readonly routes = new SimWebSocketRouteStore();
  public readonly connections = new SimWebSocketConnectionStore();

  /** What the limits on this API's connections are timed by. */
  public readonly scheduler: BackgroundScheduler;

  #routeSelectionExpression: SimWebSocketRouteSelectionExpression;
  #clientRefusal: string | undefined;

  constructor(properties: SimWebSocketApiProperties) {
    super(properties);
    this.scheduler = properties.scheduler;
    this.#routeSelectionExpression = properties.routeSelectionExpression;
  }

  /**
   * The expression that picks a route from each message, as it was written.
   */
  get routeSelectionExpression(): string {
    return this.#routeSelectionExpression.text;
  }

  /**
   * The generated endpoint for this API. A client connects to it with the
   * stage name on the end.
   *
   * The API Gateway reference leaves the scheme out. The Terraform AWS
   * provider documents this field as `wss://` for a WebSocket API.
   */
  get apiEndpoint(): string {
    return `wss://${this.hostname}`;
  }

  /**
   * Why this API refuses clients while it has no `$connect` route, or undefined
   * for one that accepts them.
   */
  get clientRefusal(): string | undefined {
    return this.#clientRefusal;
  }

  /**
   * Refuse every client until this API has a `$connect` route. This is for an
   * API that was meant to have one the simulation could not make.
   */
  refuseClients(reason: string): void {
    this.#clientRefusal = reason;
  }

  /**
   * Change this API, as UpdateApi does.
   */
  update(changes: SimWebSocketApiUpdate): void {
    this.updateSettings(changes);
    this.#routeSelectionExpression =
      changes.routeSelectionExpression ?? this.#routeSelectionExpression;
  }

  /**
   * Find the route a message goes to.
   *
   * The key the expression produces has to match a route key exactly. A
   * message naming a predefined route goes to `$default`, since those three
   * answer connection events and a message is not one.
   */
  routeForMessage(message: string): SimWebSocketRoute | undefined {
    const routeKey = this.#routeSelectionExpression.evaluate(message);
    const named =
      routeKey === undefined || routeKey.startsWith("$")
        ? undefined
        : this.routes.findByKey(routeKey);

    return named ?? this.routes.findByKey(simWebSocketDefaultRouteKey);
  }

  /**
   * Find a stage this API serves on a hostname.
   *
   * Another hostname can resolve to the API, and the API serves its stages on
   * its generated endpoint alone. A disabled endpoint serves none.
   */
  stageAt(hostname: string, stageName: string): SimHttpApiStage | undefined {
    const logicalName = simRoute53LogicalHostname(hostname);

    if (
      this.disableExecuteApiEndpoint ||
      (logicalName !== this.logicalHostname && logicalName !== this.hostname)
    ) {
      return undefined;
    }

    return this.stages.find(stageName);
  }

  /**
   * Get the AWS-like view of this API.
   */
  view(): SimHttpApiView {
    return simHttpApiView(this);
  }
}
