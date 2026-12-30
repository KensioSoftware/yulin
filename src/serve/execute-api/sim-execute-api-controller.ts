import { SimApiGatewayServiceController } from "../../service/apigateway/serve/sim-api-gateway-controller.js";
import { SimApiGatewayV2ServiceController } from "../../service/apigatewayv2/serve/sim-api-gateway-v2-controller.js";
import { SimApiGatewayV2Router } from "../../service/apigatewayv2/serve/sim-api-gateway-v2-router.js";
import { SimWebSocketAddressResolver } from "../../service/apigatewayv2/websocket/serve/sim-web-socket-address.js";
import {
  isSimWebSocketManagementUrl,
  SimWebSocketManagementController,
} from "../../service/apigatewayv2/websocket/management/sim-web-socket-management-controller.js";
import type { SimAws } from "../../service/aws/sim-aws.js";
import type {
  SimAwsServiceController,
  SimAwsServiceRequest,
} from "../controller/sim-service-controller.js";

interface SimExecuteApiControllerProperties {
  readonly simAws: SimAws;
}

/**
 * Localhost HTTP controller for the `execute-api` endpoint, and for custom
 * domain names mapped to an HTTP or WebSocket API.
 *
 * API Gateway issues REST APIs and HTTP APIs an endpoint under one hostname
 * shape, `<api-id>.execute-api.<region>.amazonaws.com`, and a REST API id
 * looks exactly like an HTTP API id. The hostname therefore says which
 * endpoint was addressed and not which service owns it, so the request is
 * handed to whichever service allocated the id.
 *
 * That split is made here rather than while the hostname is resolved, for the
 * same reason a load balancer's DNS name resolves before anything asks whether
 * a load balancer still answers on it. Resolution recognises shape, and what
 * exists is settled when the request is routed.
 *
 * An id neither service allocated goes to the HTTP API controller, which
 * answers for an API that is not there.
 *
 * A WebSocket API answers HTTP requests at `@connections` alone. Its
 * other paths take WebSocket connections, and the HTTP API controller answers
 * an ordinary request to one with a 404.
 */
export class SimExecuteApiController implements SimAwsServiceController {
  private readonly simAws: SimAws;
  private readonly restApis: SimApiGatewayServiceController;
  private readonly httpApis: SimApiGatewayV2ServiceController;
  private readonly webSockets: SimWebSocketAddressResolver;
  private readonly webSocketManagement: SimWebSocketManagementController;

  constructor(properties: SimExecuteApiControllerProperties) {
    this.simAws = properties.simAws;
    this.restApis = new SimApiGatewayServiceController({
      simAws: this.simAws,
    });
    this.httpApis = new SimApiGatewayV2ServiceController({
      simAws: this.simAws,
    });
    this.webSockets = new SimWebSocketAddressResolver({
      router: new SimApiGatewayV2Router({ simAws: this.simAws }),
    });
    this.webSocketManagement = new SimWebSocketManagementController({
      simAws: this.simAws,
    });
  }

  /**
   * Hand the request to the service that owns the API id it addressed.
   */
  async handleRequest(serviceRequest: SimAwsServiceRequest): Promise<Response> {
    if (this.isManagementRequest(serviceRequest)) {
      return await this.webSocketManagement.handle({
        target: serviceRequest.target,
        request: serviceRequest.request,
        caller: serviceRequest.caller.toCaller(),
        sourceIp: serviceRequest.sourceIp,
        body: serviceRequest.body,
      });
    }

    return await this.owner(serviceRequest.target.resourceName).handleRequest(
      serviceRequest,
    );
  }

  /**
   * Whether a request manages the connections of a WebSocket API. A path of
   * the same shape on an API of another kind is one of its own routes.
   */
  private isManagementRequest(serviceRequest: SimAwsServiceRequest): boolean {
    return (
      isSimWebSocketManagementUrl(new URL(serviceRequest.request.url)) &&
      this.webSockets.serves(serviceRequest.target)
    );
  }

  /**
   * The controller for a resource. No REST API has the name of a custom domain,
   * and one of those goes to the HTTP API controller.
   */
  private owner(apiId: string): SimAwsServiceController {
    const isRestApi =
      this.simAws.serviceFactory.registries.restApi.accountIdForApi(apiId) !==
      undefined;

    return isRestApi ? this.restApis : this.httpApis;
  }
}
