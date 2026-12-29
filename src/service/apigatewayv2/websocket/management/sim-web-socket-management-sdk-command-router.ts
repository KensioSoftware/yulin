import { simSdkClientEndpoint } from "../../../../sdk/client/sim-sdk-client.js";
import { SimSdkInvalidClientError } from "../../../../sdk/error/sim-sdk.error.js";
import type {
  SimSdkCommand,
  SimSdkCommandContext,
  SimSdkCommandRoute,
  SimSdkCommandRouter,
} from "../../../../sdk/router/sim-sdk-command-router.type.js";
import { SimAwsLocalUrl } from "../../../../serve/http/url/sim-aws-local-url.js";
import type { SimResponseMetadata } from "../../../aws/metadata/response-metadata.type.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { simHttpApiPathSegments } from "../../api/route/path/sim-http-api-path-segments.js";
import {
  SimWebSocketManagement,
  type SimWebSocketManagementRequest,
} from "./sim-web-socket-management.js";

/**
 * The members every management API Command reads, and the payload one adds.
 */
interface SimWebSocketManagementCommandInput {
  readonly ConnectionId?: string | undefined;
  readonly Data?: Uint8Array | string | undefined;
}

interface SimGetConnectionCommandOutput {
  readonly ConnectedAt: Date;
  readonly Identity: {
    readonly SourceIp: string;
    readonly UserAgent: string | undefined;
  };
  readonly LastActiveAt: Date;
  readonly $metadata: SimResponseMetadata;
}

/**
 * Routes the Commands of an intercepted `ApiGatewayManagementApiClient` to the
 * WebSocket API its endpoint names.
 */
export class SimWebSocketManagementSdkCommandRouter implements SimSdkCommandRouter {
  readonly #simAws: SimAws;
  readonly #management: SimWebSocketManagement;
  readonly #routes: ReadonlyMap<string, SimSdkCommandRoute>;

  constructor(properties: { readonly simAws: SimAws }) {
    this.#simAws = properties.simAws;
    this.#management = new SimWebSocketManagement(properties);
    this.#routes = new Map<string, SimSdkCommandRoute>([
      [
        "PostToConnectionCommand",
        async (command, context): Promise<unknown> =>
          this.#post(command, context),
      ],
      [
        "GetConnectionCommand",
        async (command, context): Promise<unknown> =>
          this.#get(command, context),
      ],
      [
        "DeleteConnectionCommand",
        async (command, context): Promise<unknown> =>
          this.#delete(command, context),
      ],
    ]);
  }

  /** The SDK Command names the management API can handle. */
  supportedCommandNames(): readonly string[] {
    return this.#routes.keys().toArray();
  }

  /** The management API operation behind one SDK Command name. */
  route(commandName: string): SimSdkCommandRoute | undefined {
    return this.#routes.get(commandName);
  }

  async #post(
    command: SimSdkCommand,
    context: SimSdkCommandContext,
  ): Promise<{ $metadata: SimResponseMetadata }> {
    const { Data = "" } = commandInput(command);

    this.#management.post(
      await this.#request(command, context),
      Buffer.from(Data as Uint8Array),
    );

    return { $metadata: { httpStatusCode: 200 } };
  }

  async #get(
    command: SimSdkCommand,
    context: SimSdkCommandContext,
  ): Promise<SimGetConnectionCommandOutput> {
    const connection = this.#management.get(
      await this.#request(command, context),
    );

    return {
      ConnectedAt: connection.connectedAt,
      Identity: {
        SourceIp: connection.sourceIp,
        UserAgent: connection.userAgent,
      },
      LastActiveAt: connection.lastActiveAt,
      $metadata: { httpStatusCode: 200 },
    };
  }

  async #delete(
    command: SimSdkCommand,
    context: SimSdkCommandContext,
  ): Promise<{ $metadata: SimResponseMetadata }> {
    await this.#management.delete(await this.#request(command, context));

    return { $metadata: { httpStatusCode: 204 } };
  }

  /**
   * Read which connection a Command addresses, from its input and from the
   * endpoint of the client that sent it.
   */
  async #request(
    command: SimSdkCommand,
    { client, caller }: SimSdkCommandContext,
  ): Promise<SimWebSocketManagementRequest> {
    const { ConnectionId: connectionId } = commandInput(command);

    if (connectionId === undefined || connectionId === "") {
      // The SDK refuses this itself, before it sends anything.
      throw new Error("No value provided for input HTTP label: ConnectionId.");
    }

    const endpoint = await simSdkClientEndpoint(client);

    if (endpoint === undefined) {
      throw new SimSdkInvalidClientError(
        "An ApiGatewayManagementApiClient needs the endpoint of the " +
          "WebSocket API it manages, such as " +
          "https://<api-id>.execute-api.<region>.amazonaws.com/<stage>",
      );
    }

    const { hostname, pathname } = new SimAwsLocalUrl({
      input: endpoint,
    }).toURL();
    const target = this.#simAws.route53().resolveHttpHost(hostname);

    if (
      target?.service !== "executeApi" &&
      target?.service !== "apiGatewayDomain"
    ) {
      throw new SimSdkInvalidClientError(
        `No simulated WebSocket API at ${endpoint.hostname}, the endpoint of ` +
          `an ApiGatewayManagementApiClient`,
      );
    }

    return {
      target,
      hostname,
      segments: simHttpApiPathSegments(pathname),
      connectionId,
      caller,
    };
  }
}

function commandInput(
  command: SimSdkCommand,
): SimWebSocketManagementCommandInput {
  return command.input ?? {};
}
