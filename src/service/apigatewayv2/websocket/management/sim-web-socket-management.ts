import type { SimAwsServiceTarget } from "../../../../serve/controller/sim-service-controller.js";
import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { SimIamCallerIdentifier } from "../../../iam/error/sim-iam-caller-identifier.js";
import { simAwsSourceIpCondition } from "../../../iam/request/sim-aws-source-ip-condition.js";
import { SimHttpApiExecuteApiArn } from "../../api/sim-http-api-execute-api-arn.js";
import { SimApiGatewayV2Router } from "../../serve/sim-api-gateway-v2-router.js";
import type { SimWebSocketConnection } from "../connection/sim-web-socket-connection.js";
import { SimWebSocketEndpoint } from "../serve/sim-web-socket-endpoint.js";
import {
  SimWebSocketForbidden,
  SimWebSocketGone,
} from "./sim-web-socket-management.error.js";

/**
 * The IAM action a request to manage a connection is authorized against.
 */
const manageConnectionsAction = "execute-api:ManageConnections";

/**
 * What AWS names a connection by in the resource it authorizes. Its access
 * denied messages carry this placeholder where the connection id would go.
 */
const connectionResource = "@connections/{connectionId}";

type SimWebSocketManagementMethod = "POST" | "GET" | "DELETE";

/**
 * Which connection a request addresses, and who is asking.
 */
export interface SimWebSocketManagementRequest {
  /** The API the endpoint's hostname resolved to. */
  readonly target: SimAwsServiceTarget;
  /** The hostname of the endpoint, as the request addressed it. */
  readonly hostname: string;
  readonly stageName: string;
  readonly connectionId: string;
  /** Left out for a request made by whoever is running. */
  readonly caller?: SimAwsCaller | undefined;
  readonly sourceIp?: string | undefined;
}

/**
 * The `@connections` management API of every WebSocket API in a simulated AWS
 * environment.
 *
 * Each API serves it at its own endpoint. The endpoint decides which API is
 * managed, whatever Account and Region the caller is in.
 */
export class SimWebSocketManagement {
  readonly #simAws: SimAws;
  readonly #router: SimApiGatewayV2Router;
  readonly #endpoint: SimWebSocketEndpoint;
  readonly #callerIdentifier = new SimIamCallerIdentifier();

  constructor(properties: { readonly simAws: SimAws }) {
    this.#simAws = properties.simAws;
    this.#router = new SimApiGatewayV2Router(properties);
    this.#endpoint = new SimWebSocketEndpoint(properties);
  }

  /**
   * Send a message to the client of a connection. API Gateway sends text, and
   * reads the bytes it was given as UTF-8.
   */
  post(request: SimWebSocketManagementRequest, data: Uint8Array): void {
    const connection = this.#connection(request, "POST");

    connection.active(this.#simAws.now());
    connection.post(Buffer.from(data).toString("utf8"));
  }

  /**
   * Find an open connection, to describe it.
   */
  get(request: SimWebSocketManagementRequest): SimWebSocketConnection {
    return this.#connection(request, "GET");
  }

  /**
   * Close a connection, and wait for its `$disconnect` route to finish.
   */
  async delete(request: SimWebSocketManagementRequest): Promise<void> {
    await this.#endpoint.close(this.#connection(request, "DELETE"), {
      code: 1000,
      reason: "Connection Closed Normally",
    });
  }

  /**
   * Find the connection a request addresses, once its caller is allowed to
   * manage it. Authorization comes first, and a caller refused by it learns
   * nothing about which connections are open.
   */
  #connection(
    request: SimWebSocketManagementRequest,
    method: SimWebSocketManagementMethod,
  ): SimWebSocketConnection {
    const { target, hostname, stageName, connectionId } = request;
    const api = this.#router.routeWebSocket(target);
    const stage = api?.stageAt(hostname, stageName);

    if (api === undefined || stage === undefined) {
      throw new SimWebSocketForbidden(
        `Forbidden: ${hostname} serves no WebSocket API stage named ` +
          `"${stageName}". The endpoint of a management API client is ` +
          `https://<api-id>.execute-api.<region>.amazonaws.com/<stage>`,
      );
    }

    const resource = new SimHttpApiExecuteApiArn({
      api,
      stageName,
      methodAndPath: `${method}/${connectionResource}`,
    }).toString();
    const decision = this.#router.iamFor(api).authorize({
      action: manageConnectionsAction,
      resource,
      caller: request.caller,
      conditionContext: simAwsSourceIpCondition(request.sourceIp),
    });

    if (decision.isDenied) {
      const caller = this.#callerIdentifier.format(decision.caller.principal);
      const reason =
        decision.denialReason === undefined ? "" : ` ${decision.denialReason}`;

      throw new SimWebSocketForbidden(
        `User: ${caller} is not authorized to perform: ` +
          `${manageConnectionsAction} on resource: ${resource}${reason}`,
      );
    }

    const connection = api.connections.find(connectionId);

    if (connection?.stage !== stage) {
      throw new SimWebSocketGone(
        `No open connection ${connectionId} on stage ${stageName} of ` +
          `WebSocket API ${api.apiId}`,
      );
    }

    return connection;
  }
}
