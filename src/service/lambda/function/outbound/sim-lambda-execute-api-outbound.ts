import type { SimAwsServiceTarget } from "../../../../serve/controller/sim-service-controller.js";
import { SimAwsLocalUrl } from "../../../../serve/http/url/sim-aws-local-url.js";
import {
  isSimWebSocketManagementUrl,
  SimWebSocketManagementController,
} from "../../../apigatewayv2/websocket/management/sim-web-socket-management-controller.js";
import { SimApiGatewayV2Router } from "../../../apigatewayv2/serve/sim-api-gateway-v2-router.js";
import { SimWebSocketAddressResolver } from "../../../apigatewayv2/websocket/serve/sim-web-socket-address.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { isSimAwsApiRequest } from "./sim-lambda-aws-api-outbound.js";

/**
 * Answers what sim Lambda function code sends to the endpoint of an API the
 * simulation holds.
 *
 * Most of it is ordinary HTTP. A signed request under `/@connections` is a
 * Command an SDK bundled into the function has serialized.
 */
export class SimLambdaExecuteApiOutbound {
  readonly #simAws: SimAws;
  readonly #webSockets: SimWebSocketAddressResolver;
  readonly #management: SimWebSocketManagementController;

  constructor({ simAws }: { readonly simAws: SimAws }) {
    this.#simAws = simAws;
    this.#webSockets = new SimWebSocketAddressResolver({
      router: new SimApiGatewayV2Router({ simAws }),
    });
    this.#management = new SimWebSocketManagementController({ simAws });
  }

  /**
   * Whether a hostname is the endpoint of an API of this simulation, REST,
   * HTTP or WebSocket.
   */
  serves(hostname: string): boolean {
    const target = hostname.includes(".execute-api.")
      ? this.#target(hostname)
      : undefined;

    if (target?.service !== "executeApi") {
      return false;
    }

    const { restApi, httpApi } = this.#simAws.serviceFactory.registries;

    return [restApi, httpApi].some(
      (registry) => registry.accountIdForApi(target.resourceName) !== undefined,
    );
  }

  /**
   * Answer an SDK call to manage a WebSocket API's connections, or nothing for
   * any other request.
   *
   * The SDK signed it with the placeholder credentials the runtime puts in the
   * environment. The call goes on with no caller, and is authorized as the
   * execution Role the invocation is running as.
   *
   * The answer carries simulated time, which the SDK corrects its clock from.
   */
  async manageConnections(request: Request): Promise<Response | undefined> {
    const url = new URL(request.url);

    if (!isSimWebSocketManagementUrl(url) || !isSimAwsApiRequest(request)) {
      return undefined;
    }

    const target = this.#target(url.hostname);

    if (target === undefined || !this.#webSockets.serves(target)) {
      return undefined;
    }

    const response = await this.#management.handle({
      target,
      request,
      body: new Uint8Array(await request.arrayBuffer()),
    });

    response.headers.set("date", this.#simAws.now().toUTCString());

    return response;
  }

  #target(hostname: string): SimAwsServiceTarget | undefined {
    const local = new SimAwsLocalUrl({ input: `https://${hostname}` }).toURL();

    return this.#simAws.route53().resolveHttpHost(local.hostname);
  }
}
