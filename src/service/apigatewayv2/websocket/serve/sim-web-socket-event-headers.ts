import {
  orNull,
  simPayload1Headers,
  simPayload1QueryStringParameters,
  type SimPayload1Values,
} from "../../../../serve/payload-1/sim-payload-1-request-parts.js";
import type { SimProxiedConnection } from "../../../../serve/proxy/sim-proxy-headers.js";

/**
 * The names AWS's sample `$connect` event writes, which are the ones API
 * Gateway sets and the ones a WebSocket client always sends.
 */
const documentedNames = [
  "Host",
  "Sec-WebSocket-Extensions",
  "Sec-WebSocket-Key",
  "Sec-WebSocket-Protocol",
  "Sec-WebSocket-Version",
  "X-Amzn-Trace-Id",
  "X-Forwarded-For",
  "X-Forwarded-Port",
  "X-Forwarded-Proto",
];

/** The headers that ask for the upgrade, which the event leaves out. */
const upgradeHeaders = new Set(["connection", "upgrade"]);

/**
 * The headers of a `$connect` event.
 *
 * A Fetch API request lower-cases its header names. `headerNames` holds them
 * as the client wrote them, and the event uses that spelling.
 */
export function simWebSocketConnectHeaders(
  request: Request,
  headerNames: readonly string[],
  proxied: SimProxiedConnection,
): SimPayload1Values {
  const written = new Map(
    [...headerNames, ...documentedNames].map((name) => [
      name.toLowerCase(),
      name,
    ]),
  );
  const { single, multi } = simPayload1Headers(request, proxied);
  const named = <Value>(values: Record<string, Value>): Record<string, Value> =>
    Object.fromEntries(
      Object.entries(values)
        .filter(([name]) => !upgradeHeaders.has(name))
        .map(([name, value]) => [written.get(name) ?? name, value]),
    );

  return { single: named(single), multi: named(multi) };
}

interface SimWebSocketQueryString {
  readonly queryStringParameters?: Record<string, string>;
  readonly multiValueQueryStringParameters?: Record<string, string[]>;
}

/**
 * The query string of a `$connect` event, left out when there is none.
 */
export function simWebSocketConnectQueryString(
  request: Request,
): SimWebSocketQueryString {
  const { single, multi } = simPayload1QueryStringParameters(
    new URL(request.url).searchParams,
  );

  return orNull(single) === null
    ? {}
    : {
        queryStringParameters: single,
        multiValueQueryStringParameters: multi,
      };
}

/**
 * The headers of a `$disconnect` event, as AWS's sample event has them.
 */
export function simWebSocketDisconnectHeaders(
  domainName: string,
): SimPayload1Values {
  const single = {
    Host: domainName,
    "x-api-key": "",
    "X-Forwarded-For": "",
    "x-restapi": "",
  };

  return {
    single,
    multi: Object.fromEntries(
      Object.entries(single).map(([name, value]) => [name, [value]]),
    ),
  };
}
