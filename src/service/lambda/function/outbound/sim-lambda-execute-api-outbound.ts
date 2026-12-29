import type { SimAwsServiceTarget } from "../../../../serve/controller/sim-service-controller.js";
import { SimAwsLocalUrl } from "../../../../serve/http/url/sim-aws-local-url.js";
import {
  isSimWebSocketManagementUrl,
  SimWebSocketManagementController,
} from "../../../apigatewayv2/websocket/management/sim-web-socket-management-controller.js";
import { SimApiGatewayV2Router } from "../../../apigatewayv2/serve/sim-api-gateway-v2-router.js";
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
  readonly #router: SimApiGatewayV2Router;
  readonly #management: SimWebSocketManagementController;

  constructor({ simAws }: { readonly simAws: SimAws }) {
    this.#simAws = simAws;
    this.#router = new SimApiGatewayV2Router({ simAws });
    this.#management = new SimWebSocketManagementController({ simAws });
  }

  /**
   * Whether a hostname is the endpoint of an API of this simulation, REST,
   * HTTP or WebSocket.
   */
  serves(hostname: string): boolean {
    const target = this.#target(hostname);

    if (target === undefined) {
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
    const target = this.#target(url.hostname);

    if (
      target === undefined ||
      !isSimWebSocketManagementUrl(url) ||
      !isSimAwsApiRequest(request) ||
      this.#router.routeWebSocket(target) === undefined
    ) {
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
    if (!hostname.includes(".execute-api.")) {
      return undefined;
    }

    const local = new SimAwsLocalUrl({ input: `https://${hostname}` }).toURL();
    const target = this.#simAws.route53().resolveHttpHost(local.hostname);

    return target?.service === "executeApi" ? target : undefined;
  }
}
