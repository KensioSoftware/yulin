import { simHttpApiCorsOriginMatches } from "./sim-http-api-cors-origin.js";
import type {
  SimHttpApiCorsConfiguration,
  SimHttpApiCorsConfigurationView,
} from "./sim-http-api-cors.type.js";

/**
 * Whether a request is a CORS preflight: an `OPTIONS` request naming the
 * origin asking and the method it means to use.
 */
export function isSimHttpApiPreflight(request: Request): boolean {
  return (
    request.method === "OPTIONS" &&
    request.headers.has("origin") &&
    request.headers.has("access-control-request-method")
  );
}

/**
 * The CORS configuration an HTTP API answers cross-origin requests with.
 *
 * The origin is the only thing decided here. The allowed methods and headers
 * are reported as they were configured, and comparing the request against them
 * is the browser's work.
 */
export class SimHttpApiCors {
  readonly #configuration: SimHttpApiCorsConfigurationView;

  constructor(configuration: SimHttpApiCorsConfiguration) {
    this.#configuration = copyOf(configuration);
  }

  /**
   * The CORS headers one request's response carries. A request naming no
   * origin, or one the API does not allow, gets none. An `OPTIONS` request has
   * to be a complete preflight to get any.
   */
  headersFor(request: Request): ReadonlyMap<string, string> {
    const allowedOrigin = this.#allowedOrigin(request.headers.get("origin"));

    const isPreflight = isSimHttpApiPreflight(request);

    if (
      allowedOrigin === undefined ||
      (!isPreflight && request.method === "OPTIONS")
    ) {
      return new Map();
    }

    const headers = new Map([["access-control-allow-origin", allowedOrigin]]);

    if (this.#configuration.AllowCredentials === true) {
      headers.set("access-control-allow-credentials", "true");
    }

    const lists = isPreflight
      ? this.#preflightHeaders()
      : this.#responseHeaders();

    for (const [name, value] of lists) {
      if (value.length > 0) {
        headers.set(name, value);
      }
    }

    return headers;
  }

  /**
   * The configuration as the API reports it.
   */
  view(): SimHttpApiCorsConfigurationView {
    return copyOf(this.#configuration);
  }

  /** The headers that only a preflight response carries. */
  #preflightHeaders(): (readonly [string, string])[] {
    const { AllowMethods, AllowHeaders, MaxAge } = this.#configuration;

    return [
      ["access-control-allow-methods", (AllowMethods ?? []).join(",")],
      ["access-control-allow-headers", (AllowHeaders ?? []).join(",")],
      ["access-control-max-age", MaxAge?.toString() ?? ""],
    ];
  }

  /** The headers that only the response to the request itself carries. */
  #responseHeaders(): (readonly [string, string])[] {
    const { ExposeHeaders } = this.#configuration;

    return [["access-control-expose-headers", (ExposeHeaders ?? []).join(",")]];
  }

  /**
   * What `access-control-allow-origin` says to an origin, if it is allowed.
   *
   * An API allowing every origin says `*`. Any other match names the origin
   * that asked, since the header holds one origin.
   */
  #allowedOrigin(origin: string | null): string | undefined {
    if (origin === null) {
      return undefined;
    }

    const allowed = this.#configuration.AllowOrigins ?? [];

    if (allowed.includes("*")) {
      return "*";
    }

    return allowed.some((entry) => simHttpApiCorsOriginMatches(entry, origin))
      ? origin
      : undefined;
  }
}

/**
 * Copy a configuration, leaving out the members it says nothing about.
 */
function copyOf(
  configuration: SimHttpApiCorsConfiguration,
): SimHttpApiCorsConfigurationView {
  return structuredClone(
    Object.fromEntries(
      Object.entries(configuration).filter(([, value]) => value !== undefined),
    ),
  );
}
