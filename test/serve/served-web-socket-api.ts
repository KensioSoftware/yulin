import { onTestFinished } from "vitest";

import { serveSimAws } from "../../src/serve/index.js";
import type { SimAwsLocalServer } from "../../src/serve/index.js";
import type { SimWebSocketEvent } from "../../src/service/apigatewayv2/websocket/serve/sim-web-socket-event.type.js";
import {
  simWebSocketApiLambdaProxyFactory,
  type SimWebSocketApiLambdaProxyInput,
} from "../../src/service/apigatewayv2/websocket/sim-web-socket-api-lambda-proxy.factory.js";
import type { SimWebSocketApi } from "../../src/service/apigatewayv2/websocket/sim-web-socket-api.js";
import { SimAws } from "../../src/service/aws/sim-aws.js";

export interface ServedWebSocketApi {
  readonly simAws: SimAws;
  readonly srv: SimAwsLocalServer;
  readonly api: SimWebSocketApi;
  /** The local URL of the API's `dev` stage. */
  readonly url: URL;
  /** Every event the API's function was invoked with. */
  readonly events: readonly SimWebSocketEvent[];
}

/**
 * Serve a new WebSocket API on localhost until the test finishes.
 */
export async function servedWebSocketApi(
  input: Partial<SimWebSocketApiLambdaProxyInput> = {},
  simAws: SimAws = new SimAws(),
): Promise<ServedWebSocketApi> {
  const { handler = (): unknown => ({ statusCode: 200 }), ...rest } = input;
  const events: SimWebSocketEvent[] = [];
  const api = await simWebSocketApiLambdaProxyFactory.make(
    {
      routeKeys: ["$connect", "$default", "$disconnect"],
      ...rest,
      handler: (event) => {
        events.push(event);

        return handler(event);
      },
    },
    simAws,
  );
  const srv = await serveSimAws({ simAws });
  onTestFinished(async () => {
    await srv.close();
  });

  return {
    simAws,
    srv,
    api,
    url: srv.localUrl(`${api.apiEndpoint}/dev`),
    events,
  };
}
