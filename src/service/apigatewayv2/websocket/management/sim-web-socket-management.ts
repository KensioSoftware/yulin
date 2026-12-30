import type { SimAwsServiceTarget } from "../../../../serve/controller/sim-service-controller.js";
import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { SimIamCallerIdentifier } from "../../../iam/error/sim-iam-caller-identifier.js";
import { simAwsSourceIpCondition } from "../../../iam/request/sim-aws-source-ip-condition.js";
import { SimHttpApiExecuteApiArn } from "../../api/sim-http-api-execute-api-arn.js";
import { SimApiGatewayV2Router } from "../../serve/sim-api-gateway-v2-router.js";
import type { SimWebSocketConnection } from "../connection/sim-web-socket-connection.js";
import { isSimWebSocketMessageTooLarge } from "../connection/sim-web-socket-message-size.js";
import { SimWebSocketAddressResolver } from "../serve/sim-web-socket-address.js";
import { SimWebSocketEndpoint } from "../serve/sim-web-socket-endpoint.js";
import {
  SimWebSocketForbidden,
  SimWebSocketGone,
  SimWebSocketPayloadTooLarge,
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
  /** The API or custom domain name the endpoint's hostname resolved to. */
  readonly target: SimAwsServiceTarget;
  /** The hostname of the endpoint, as the request addressed it. */
  readonly hostname: string;
  /** The path of the endpoint, up to `/@connections`. */
  readonly segments: readonly string[];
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
  readonly #router: SimApiGatewayV2Router;
  readonly #addresses: SimWebSocketAddressResolver;
  readonly #endpoint: SimWebSocketEndpoint;
  readonly #callerIdentifier = new SimIamCallerIdentifier();

  constructor(properties: { readonly simAws: SimAws }) {
    this.#router = new SimApiGatewayV2Router(properties);
    this.#addresses = new SimWebSocketAddressResolver({ router: this.#router });
    this.#endpoint = new SimWebSocketEndpoint(properties);
  }

  /**
   * Send a message to the client of a connection. API Gateway sends text, and
   * reads the bytes it was given as UTF-8.
   *
   * AWS does not document whether it looks at the size or the connection first.
   */
  post(request: SimWebSocketManagementRequest, data: Uint8Array): void {
    const connection = this.#connection(request, "POST");

    const message = Buffer.from(data).toString("utf8");

    requireSendable(message);
    connection.post(message);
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
    const { target, hostname, segments, connectionId } = request;
    const address = this.#addresses.resolve(target, hostname, segments);

    if (address === undefined || address.path.length > 0) {
      throw new SimWebSocketForbidden(
        `Forbidden: no WebSocket API stage at ${hostname}/` +
          `${segments.join("/")}. The endpoint of a management API client is ` +
          `https://<api-id>.execute-api.<region>.amazonaws.com/<stage>, or a ` +
          `custom domain name with the base path mapped to the stage`,
      );
    }

    const { api, stage } = address;
    const { stageName } = stage;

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

/**
 * Refuse a message over the size a WebSocket API sends. The size is that of the
 * text the client would get. Bytes that are not valid UTF-8 grow when they are
 * read as text.
 */
function requireSendable(message: string): void {
  if (isSimWebSocketMessageTooLarge(message)) {
    throw new SimWebSocketPayloadTooLarge(
      `The message is ${String(Buffer.byteLength(message))} bytes, and the maximum ` +
        `size of a WebSocket message is 128 KB`,
    );
  }
}
