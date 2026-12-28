import type { SimHttpApiCorsConfiguration } from "../api/cors/sim-http-api-cors.type.js";
import type { SimHttpApiOpenApiValue } from "./sim-http-api-openapi-value.js";

const members = new Set([
  "allowOrigins",
  "allowMethods",
  "allowHeaders",
  "exposeHeaders",
  "allowCredentials",
  "maxAge",
]);

/**
 * Read a document's `x-amazon-apigateway-cors` extension, if it has one.
 *
 * https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-swagger-extensions-cors-configuration.html
 */
export function simHttpApiOpenApiCors(
  value: SimHttpApiOpenApiValue,
): SimHttpApiCorsConfiguration | undefined {
  const cors = value.optionalObject();

  if (cors === undefined) {
    return undefined;
  }

  for (const name of cors.memberNames()) {
    if (!members.has(name)) {
      throw cors.member(name).refusal("is not a CORS configuration member");
    }
  }

  return {
    AllowOrigins: cors.member("allowOrigins").optionalStringList(),
    AllowMethods: cors.member("allowMethods").optionalStringList(),
    AllowHeaders: cors.member("allowHeaders").optionalStringList(),
    ExposeHeaders: cors.member("exposeHeaders").optionalStringList(),
    AllowCredentials: cors.member("allowCredentials").optionalBoolean(),
    MaxAge: cors.member("maxAge").optionalNumber(),
  };
}
