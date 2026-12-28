import { SimHttpApiCors } from "../../api/cors/sim-http-api-cors.js";
import type { SimHttpApiCorsConfiguration } from "../../api/cors/sim-http-api-cors.type.js";
import { SimApiGatewayV2BadRequest } from "../../error/sim-api-gateway-v2.error.js";
import type { SimApiGatewayV2UnsimulatedInput } from "../sim-api-gateway-v2-unsimulated-input.js";

/**
 * The members of a CORS configuration, which is every one AWS has.
 */
export const simHttpApiCorsMembers = [
  "AllowOrigins",
  "AllowMethods",
  "AllowHeaders",
  "ExposeHeaders",
  "AllowCredentials",
  "MaxAge",
];

/**
 * Whether a `MaxAge` is in the range the API's service model gives it.
 */
export function isSimHttpApiCorsMaxAge(maxAge: number): boolean {
  return maxAge >= -1 && maxAge <= 86_400;
}

/**
 * Read the `CorsConfiguration` an API is created or updated with, if it has
 * one.
 */
export function simHttpApiCorsInput(
  configuration: SimHttpApiCorsConfiguration | undefined,
  unsimulated: SimApiGatewayV2UnsimulatedInput,
): SimHttpApiCors | undefined {
  if (configuration === undefined) {
    return undefined;
  }

  unsimulated.refuseUnaccepted(
    configuration,
    simHttpApiCorsMembers,
    "CorsConfiguration.",
  );

  const { MaxAge: maxAge } = configuration;

  if (
    maxAge !== undefined &&
    !(Number.isSafeInteger(maxAge) && isSimHttpApiCorsMaxAge(maxAge))
  ) {
    throw new SimApiGatewayV2BadRequest(
      `CorsConfiguration MaxAge is ${String(maxAge)}, and it has to be a ` +
        `whole number of seconds from -1 to 86400`,
    );
  }

  return new SimHttpApiCors(configuration);
}
