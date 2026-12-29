import { SimRestJsonProtocol } from "../../../../serve/http/api/rest-json/sim-rest-json-response.js";
import type { SimAwsServiceTarget } from "../../../../serve/controller/sim-service-controller.js";
import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { simHttpApiPathSegments } from "../../api/route/path/sim-http-api-path-segments.js";
import type { SimWebSocketConnection } from "../connection/sim-web-socket-connection.js";
import { SimWebSocketForbidden } from "./sim-web-socket-management.error.js";
import {
  SimWebSocketManagement,
  type SimWebSocketManagementRequest,
} from "./sim-web-socket-management.js";

/**
 * An HTTP request to the endpoint of a WebSocket API.
 */
interface SimWebSocketManagementHttpRequest {
  readonly target: SimAwsServiceTarget;
  readonly request: Request;
  /** Left out for a request made by whoever is running. */
  readonly caller?: SimAwsCaller | undefined;
  readonly sourceIp?: string | undefined;
  readonly body?: Uint8Array | undefined;
}

const collection = "@connections";

/**
 * Whether a URL is under the path the management API is served at. That is
 * `/{stage}/@connections` on the generated endpoint, and `/@connections` after
 * any base path on a custom domain name.
 */
export function isSimWebSocketManagementUrl(url: URL): boolean {
  return pathSegments(url).includes(collection);
}

/**
 * Serves the `@connections` management API over HTTP.
 */
export class SimWebSocketManagementController {
  readonly #management: SimWebSocketManagement;
  readonly #protocol = new SimRestJsonProtocol();

  constructor(properties: { readonly simAws: SimAws }) {
    this.#management = new SimWebSocketManagement(properties);
  }

  /**
   * Answer a request to `@connections/{connection_id}` on an endpoint.
   */
  async handle(
    httpRequest: SimWebSocketManagementHttpRequest,
  ): Promise<Response> {
    try {
      return await this.#answer(httpRequest);
    } catch (error) {
      return this.#protocol.failure(error);
    }
  }

  async #answer(
    httpRequest: SimWebSocketManagementHttpRequest,
  ): Promise<Response> {
    const { request, body = new Uint8Array() } = httpRequest;
    const managed = managementRequest(httpRequest);

    switch (request.method) {
      case "POST": {
        this.#management.post(managed, body);

        return new Response(null, { status: 200 });
      }
      case "GET": {
        return this.#protocol.response(
          connectionDocument(this.#management.get(managed)),
          200,
        );
      }
      case "DELETE": {
        await this.#management.delete(managed);

        return new Response(null, { status: 204 });
      }
      default: {
        throw new SimWebSocketForbidden(
          `Forbidden: @connections takes POST, GET and DELETE, and was sent ${request.method}`,
        );
      }
    }
  }
}

function managementRequest(
  httpRequest: SimWebSocketManagementHttpRequest,
): SimWebSocketManagementRequest {
  const { request, target, caller, sourceIp } = httpRequest;
  const url = new URL(request.url);
  const segments = pathSegments(url);
  const at = segments.indexOf(collection);
  const [connectionId, ...rest] = segments.slice(at + 1);

  if (connectionId === undefined || rest.length > 0) {
    throw new SimWebSocketForbidden(
      `Forbidden: the path of a connection is ` +
        `/<stage>/@connections/<connection-id>, and ${url.pathname} is not one`,
    );
  }

  return {
    target,
    hostname: url.hostname,
    segments: segments.slice(0, at),
    connectionId,
    caller,
    sourceIp,
  };
}

/**
 * The connection as `GetConnection` describes it on the wire.
 */
function connectionDocument(
  connection: SimWebSocketConnection,
): Record<string, unknown> {
  return {
    connectedAt: connection.connectedAt.toISOString(),
    identity: {
      sourceIp: connection.sourceIp,
      userAgent: connection.userAgent,
    },
    lastActiveAt: connection.lastActiveAt.toISOString(),
  };
}

function pathSegments(url: URL): string[] {
  return simHttpApiPathSegments(url.pathname).map((segment) =>
    decoded(segment),
  );
}

/**
 * Decode a path segment, or keep one whose escapes are malformed as it is.
 */
function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}
