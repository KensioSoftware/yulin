import { isRecord } from "../../../../util/type-guard/record.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { SimStageAccessLogWriter } from "../../serve/sim-stage-access-log-writer.js";
import type { SimWebSocketConnection } from "../connection/sim-web-socket-connection.js";
import { simWebSocketAdmittedContext } from "./auth/sim-web-socket-admitted-context.js";
import type { SimWebSocketEvent } from "./sim-web-socket-event.type.js";
import type { SimWebSocketInvocation } from "./sim-web-socket-integration-invocation.js";

/**
 * What came of one connection event or message.
 */
export interface SimWebSocketOutcome {
  readonly status: number;
  /** The error the client was sent or refused with. */
  readonly errorMessage?: string | undefined;
  /** Absent when no integration ran. */
  readonly integration?: SimWebSocketIntegrationOutcome | undefined;
}

/**
 * How a route's integration went, and the simulated milliseconds it took.
 */
export interface SimWebSocketIntegrationOutcome {
  readonly invocation: SimWebSocketInvocation;
  readonly latency: number;
}

/**
 * The variables taken from an event's `requestContext`, as AWS lists them for
 * a WebSocket API.
 *
 * https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-websocket-api-mapping-template-reference.html
 */
const contextVariables = new Set<string>([
  "apiId",
  "connectedAt",
  "connectionId",
  "domainName",
  "eventType",
  "extendedRequestId",
  "messageId",
  "requestId",
  "requestTime",
  "requestTimeEpoch",
  "routeKey",
  "stage",
]);

/**
 * Writes the access log of a WebSocket API stage, a line for each connection
 * event and each message.
 */
export class SimWebSocketAccessLog {
  readonly #writer: SimStageAccessLogWriter;

  constructor({ simAws }: { readonly simAws: SimAws }) {
    this.#writer = new SimStageAccessLogWriter({ simAws, clock: simAws });
  }

  /**
   * Record an event against the stage its connection is on.
   */
  record(
    connection: SimWebSocketConnection,
    { requestContext }: SimWebSocketEvent,
    outcome: SimWebSocketOutcome,
  ): void {
    const context = simWebSocketAdmittedContext(
      connection.admission,
      requestContext,
    );
    const variables = {
      ...Object.fromEntries(
        Object.entries(context).filter(([name]) => contextVariables.has(name)),
      ),
      ...prefixed("identity", context.identity),
      ...prefixed("authorizer", context.authorizer),
      ...outcomeVariables(outcome),
    };

    this.#writer.write(
      connection.stage,
      new Map(
        Object.entries(variables).flatMap(([name, value]) =>
          value === undefined || value === "" ? [] : [[name, String(value)]],
        ),
      ),
    );
  }
}

type SimWebSocketLogVariables = Record<string, string | number | undefined>;

function prefixed(
  prefix: string,
  values: object = {},
): SimWebSocketLogVariables {
  return Object.fromEntries(
    Object.entries(values).map(([name, value]) => [
      `${prefix}.${name}`,
      String(value),
    ]),
  );
}

function outcomeVariables({
  status,
  errorMessage,
  integration,
}: SimWebSocketOutcome): SimWebSocketLogVariables {
  return {
    status,
    ...(errorMessage !== undefined && {
      "error.message": errorMessage,
      "error.messageString": JSON.stringify(errorMessage),
    }),
    ...(integration !== undefined && integrationVariables(integration)),
  };
}

/**
 * `$context.integration.status` and `$context.integrationStatus` are both the
 * status the function's own code returned. An HTTP API gives the second one
 * the status Lambda answered with, and a WebSocket API has that at
 * `$context.integration.integrationStatus`.
 */
function integrationVariables({
  invocation,
  latency,
}: SimWebSocketIntegrationOutcome): SimWebSocketLogVariables {
  const status = returnedStatus(invocation);

  return {
    integrationStatus: status,
    "integration.status": status,
    "integration.integrationStatus":
      invocation.kind === "uninvokable" ? undefined : 200,
    integrationLatency: latency,
    "integration.latency": latency,
    "integration.error": integrationErrors[invocation.kind],
  };
}

const integrationErrors = {
  answered: undefined,
  failed: "The function returned an error",
  uninvokable: "The function could not be invoked",
};

function returnedStatus(
  invocation: SimWebSocketInvocation,
): number | undefined {
  const result = invocation.kind === "answered" ? invocation.result : undefined;
  const status = isRecord(result) ? result["statusCode"] : undefined;

  return typeof status === "number" ? status : undefined;
}
