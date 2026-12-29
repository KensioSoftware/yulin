import {
  SimApiGatewayV2BadRequest,
  SimApiGatewayV2Unsimulated,
} from "../../error/sim-api-gateway-v2.error.js";
import {
  isSimHttpApiMethodToken,
  simHttpApiAnyMethod,
} from "../route/key/sim-http-api-route-method.js";

const placeholder = /\{(?<name>[^{}]+)\}/gu;

/**
 * The HTTP endpoint an `HTTP_PROXY` integration forwards its requests to.
 *
 * The URI may name path parameters of the route, as `{petID}` or as `{proxy}`
 * for a `{proxy+}` route. An integration is created before any route points at
 * it, so the names are read when a request arrives.
 */
export class SimHttpApiHttpTarget {
  /** The URI as it was configured. The API hands it back unchanged. */
  public readonly uri: string;

  /** The method the endpoint is called with, or `ANY` for the client's own. */
  public readonly method: string;

  private constructor(uri: string, method: string) {
    this.uri = uri;
    this.method = method;
  }

  /**
   * Read the endpoint an integration names.
   */
  static parse(uri: string, method: string): SimHttpApiHttpTarget {
    refuseUnsimulatedUri(uri);

    if (
      !/^https?:\/\//iu.test(uri) ||
      !URL.canParse(uri.replaceAll(placeholder, "1"))
    ) {
      throw new SimApiGatewayV2BadRequest(
        `IntegrationUri '${uri}' is not a fully qualified HTTP or HTTPS URL, ` +
          "such as https://backend.example.com/pets/{petID}",
      );
    }

    if (!isSimHttpApiMethodToken(method)) {
      throw new SimApiGatewayV2BadRequest(
        `IntegrationMethod '${method}' is not an upper-case HTTP method or ANY`,
      );
    }

    return new SimHttpApiHttpTarget(uri, method);
  }

  /**
   * The method the endpoint is called with for one client request.
   */
  methodFor(clientMethod: string): string {
    if (this.method === simHttpApiAnyMethod) {
      return clientMethod;
    }

    return this.method;
  }

  /**
   * The URL to call, with the route's path parameters in place.
   *
   * The values go in as the client encoded them. A name the route did not
   * capture is an error.
   */
  urlFor(pathParameters: Readonly<Record<string, string>>): URL {
    const captured = new Map(Object.entries(pathParameters));
    const uri = this.uri.replaceAll(
      placeholder,
      (written, name: string) => captured.get(name) ?? written,
    );
    const missing = /\{[^{}]+\}/u.exec(uri);

    if (missing !== null) {
      throw new Error(
        `The integration URI ${this.uri} names ${missing[0]}, and the route ` +
          `has no path parameter of that name`,
      );
    }

    return new URL(uri);
  }
}

/**
 * Refuse the forms of URI AWS takes and this simulation does not.
 */
function refuseUnsimulatedUri(uri: string): void {
  if (uri.startsWith("arn:")) {
    throw new SimApiGatewayV2Unsimulated(
      `IntegrationUri '${uri}' is a private integration, which reaches its ` +
        `target through a VPC link. VPC links are not simulated.`,
    );
  }

  if (uri.includes("${")) {
    throw new SimApiGatewayV2Unsimulated(
      `IntegrationUri '${uri}' names a stage variable. Stage variables are ` +
        `not simulated in an integration URI.`,
    );
  }
}
