import { isRecord } from "../../../../util/type-guard/record.js";

/**
 * Where an outgoing HTTP request from sim Lambda function code is addressed.
 */
export interface SimLambdaHttpTarget {
  readonly hostname: string;

  /** The port, for the calls that name one, or an empty string. */
  readonly port: string;
  readonly path: string;
  readonly method: string;
  readonly headers: Record<string, string>;

  /**
   * The scheme the request names, for the calls that name one. A call that
   * says nothing about it is the transport module's own scheme, which is the
   * one thing here the arguments never carry.
   */
  readonly scheme: string | undefined;
}

/**
 * Read where a call to `http.request` or `https.request` is addressed.
 *
 * Both accept a URL, an options object, or a URL followed by an options
 * object, so all three are understood here. The options are merged over the
 * URL's parts, and a missing host is `localhost`, as Node.js has it. Arguments
 * that make sense to neither form, and a request to a socket path, read as
 * undefined, which leaves the request to the host module.
 */
export function readSimLambdaHttpTarget(
  callArguments: readonly unknown[],
): SimLambdaHttpTarget | undefined {
  const [first, second] = callArguments;
  const url = requestUrl(first);
  const optionsArgument = url === undefined ? first : second;
  if (url === undefined && !isRecord(optionsArgument)) {
    return undefined;
  }

  const options = {
    ...(url !== undefined && urlOptions(url)),
    ...(isRecord(optionsArgument) && optionsArgument),
  };
  if (stringOption(options, "socketPath") !== undefined) {
    return undefined;
  }

  return {
    hostname: targetHostname(options),
    port: targetPort(options),
    path: stringOption(options, "path") ?? "/",
    method: stringOption(options, "method") ?? "GET",
    headers: targetHeaders(options),
    scheme: stringOption(options, "protocol"),
  };
}

/**
 * The port the options name, which Node.js takes as a number or a string. Zero
 * and an empty string are the scheme's own port.
 */
function targetPort(options: Record<string, unknown>): string {
  const port = options["port"];

  return typeof port === "number" && port !== 0
    ? String(port)
    : (stringOption(options, "port") ?? "");
}

/**
 * The parts of a URL, under the names the options give them.
 */
function urlOptions(url: URL): Record<string, unknown> {
  return {
    protocol: url.protocol,
    hostname: url.hostname,
    port: url.port,
    path: `${url.pathname}${url.search}`,
  };
}

function requestUrl(value: unknown): URL | undefined {
  if (value instanceof URL) {
    return value;
  }

  return typeof value === "string"
    ? (URL.parse(value) ?? undefined)
    : undefined;
}

/**
 * The hostname a request is addressed to, in lower case as a URL has it.
 *
 * `host` carries a port where `hostname` does not, and the two are otherwise
 * interchangeable, so the port is dropped to leave a name either way.
 */
function targetHostname(options: Record<string, unknown>): string {
  const hostname =
    stringOption(options, "hostname") ??
    stringOption(options, "host") ??
    "localhost";

  return hostname.replace(/:\d+$/, "").toLowerCase();
}

/**
 * The request headers, named in lower case.
 *
 * HTTP header names are case-insensitive, and what reads them here looks each
 * one up by name, so the case a caller happened to use is settled once.
 */
function targetHeaders(options: unknown): Record<string, string> {
  const headers = isRecord(options) ? options["headers"] : undefined;
  if (!isRecord(headers)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(headers)
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([name, value]) => [
        name.toLowerCase(),
        Array.isArray(value) ? value.join(",") : String(value),
      ]),
  );
}

function stringOption(options: unknown, name: string): string | undefined {
  if (!isRecord(options)) {
    return undefined;
  }

  // oxlint-disable-next-line security/detect-object-injection -- one of this module's own literal option names.
  const value = options[name];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}
