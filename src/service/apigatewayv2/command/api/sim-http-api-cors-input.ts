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

  if (maxAge !== undefined && !Number.isSafeInteger(maxAge)) {
    throw new SimApiGatewayV2BadRequest(
      `CorsConfiguration MaxAge is ${String(maxAge)}, and it has to be a ` +
        `whole number of seconds`,
    );
  }

  return new SimHttpApiCors(configuration);
}
