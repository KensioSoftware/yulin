import type { SimAwsServiceTarget } from "../../../../serve/controller/sim-service-controller.js";
import type { SimHttpApiStage } from "../../api/stage/sim-http-api-stage.js";
import type { SimApiGatewayV2Router } from "../../serve/sim-api-gateway-v2-router.js";
import { SimHttpApiDomainRouter } from "../../serve/sim-http-api-domain-router.js";
import type { SimWebSocketApi } from "../sim-web-socket-api.js";

/**
 * What a URL reaches on a WebSocket API.
 */
export interface SimWebSocketAddress {
  readonly api: SimWebSocketApi;
  readonly stage: SimHttpApiStage;
  /** The hostname the API is served on, as its events report it. */
  readonly domainName: string;
  /** The path segments after the ones that chose the stage. */
  readonly path: readonly string[];
}

interface SimWebSocketAddressResolverProperties {
  readonly router: SimApiGatewayV2Router;
}

/**
 * Finds the WebSocket API and stage a URL addresses.
 *
 * The generated endpoint takes the stage from the first path segment. A custom
 * domain name takes the API and the stage from the API mapping its path
 * matches.
 */
export class SimWebSocketAddressResolver {
  readonly #router: SimApiGatewayV2Router;
  readonly #domains: SimHttpApiDomainRouter;

  constructor({ router }: SimWebSocketAddressResolverProperties) {
    this.#router = router;
    this.#domains = new SimHttpApiDomainRouter(router.simAws);
  }

  /**
   * Whether a hostname belongs to a WebSocket API. The APIs mapped to one
   * custom domain name all have the same protocol.
   *
   * The service is checked because another service's resource, such as a
   * Bucket, can have the name of an API id.
   */
  serves(target: SimAwsServiceTarget): boolean {
    if (target.service === "executeApi") {
      return this.#router.routeWebSocket(target) !== undefined;
    }

    if (target.service !== "apiGatewayDomain") {
      return false;
    }

    const domain = this.#domains.route(target);

    return (
      domain?.apiMappings
        .list()
        .some(
          ({ apiId }) =>
            this.#domains.mappedWebSocketApi(domain, apiId) !== undefined,
        ) ?? false
    );
  }

  /**
   * Resolve a hostname and the segments of a path.
   */
  resolve(
    target: SimAwsServiceTarget,
    hostname: string,
    segments: readonly string[],
  ): SimWebSocketAddress | undefined {
    return target.service === "apiGatewayDomain"
      ? this.#mapped(target, segments)
      : this.#generated(target, hostname, segments);
  }

  #generated(
    target: SimAwsServiceTarget,
    hostname: string,
    [stageName = "", ...path]: readonly string[],
  ): SimWebSocketAddress | undefined {
    const api = this.#router.routeWebSocket(target);
    const stage = api?.stageAt(hostname, stageName);

    return api === undefined || stage === undefined
      ? undefined
      : { api, stage, domainName: api.hostname, path };
  }

  #mapped(
    target: SimAwsServiceTarget,
    segments: readonly string[],
  ): SimWebSocketAddress | undefined {
    const domain = this.#domains.route(target);
    const mapping = domain?.apiMappings.select(segments);

    if (domain === undefined || mapping === undefined) {
      return undefined;
    }

    const api = this.#domains.mappedWebSocketApi(domain, mapping.apiId);
    const stage = api?.stages.find(mapping.stage);

    return api === undefined || stage === undefined
      ? undefined
      : {
          api,
          stage,
          domainName: domain.domainName,
          path: mapping.apiMappingKey.remainder(segments),
        };
  }
}
