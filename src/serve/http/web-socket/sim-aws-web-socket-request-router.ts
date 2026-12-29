import type { SimAws } from "../../../service/aws/sim-aws.js";
import { isSimAwsRequestAuthFailure } from "../../../service/iam/request/error/sim-aws-request-auth.error.js";
import type {
  SimAwsServiceRequest,
  SimAwsServiceTarget,
} from "../../controller/sim-service-controller.js";
import { SimAwsRequestAuthenticator } from "../request/sim-aws-request-authenticator.js";
import { SimAwsAuthFailureResponse } from "../response/sim-aws-auth-failure-response.js";
import { SimAwsLocalUrl } from "../url/sim-aws-local-url.js";
import { SimAwsWebSocketRefused } from "./sim-aws-web-socket.error.js";

interface SimAwsWebSocketRequestRouterProperties {
  readonly simAws: SimAws;
  readonly authenticator?: SimAwsRequestAuthenticator;
}

/**
 * Routes and authenticates upgrade requests, as any request to simulated AWS
 * is.
 *
 * The in-process client and the local server both take their upgrade requests
 * through here, and are refused in the same way.
 */
export class SimAwsWebSocketRequestRouter {
  readonly #simAws: SimAws;
  readonly #authenticator: SimAwsRequestAuthenticator;

  constructor(properties: SimAwsWebSocketRequestRouterProperties) {
    const {
      simAws,
      authenticator = new SimAwsRequestAuthenticator({ simAws }),
    } = properties;
    this.#simAws = simAws;
    this.#authenticator = authenticator;
  }

  /**
   * The request a simulated API is asked to accept, or a thrown
   * `SimAwsWebSocketRefused`.
   */
  async route(request: Request): Promise<SimAwsServiceRequest> {
    const target = this.#target(request);

    try {
      return await this.#authenticator.authenticate(target, request);
    } catch (error) {
      /* v8 ignore if -- only a fault in the simulator reaches this */
      if (!isSimAwsRequestAuthFailure(error)) {
        throw error;
      }

      const response = new SimAwsAuthFailureResponse().build(error);

      throw new SimAwsWebSocketRefused(response.status, await response.text());
    }
  }

  #target(request: Request): SimAwsServiceTarget {
    const { hostname } = new URL(request.url);
    const local = new SimAwsLocalUrl({ input: request.url }).toURL();
    const target = this.#simAws.route53().resolveHttpHost(local.hostname);

    if (
      target?.service !== "executeApi" &&
      target?.service !== "apiGatewayDomain"
    ) {
      throw new SimAwsWebSocketRefused(
        501,
        JSON.stringify({
          message: `No simulated WebSocket API at ${hostname}`,
        }),
      );
    }

    return target;
  }
}
