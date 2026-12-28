import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimHttpApiCorsConfiguration } from "../../api/cors/sim-http-api-cors.type.js";
import {
  isSimHttpApiCorsMaxAge,
  simHttpApiCorsMembers,
} from "../../command/api/sim-http-api-cors-input.js";
import type { SimCfnApiGatewayV2PropertyParser } from "../sim-cfn-api-gateway-v2-property-parser.js";

interface SimCfnHttpApiCorsPropertiesInput {
  readonly resource: SimCfnResource;
  readonly properties: SimCfnTemplateValueRecord;
  readonly propertyParser: SimCfnApiGatewayV2PropertyParser;
}

/**
 * Read the `CorsConfiguration` of an AWS::ApiGatewayV2::Api Resource, if it
 * declares one. A member AWS does not have is recorded and left out.
 */
export function simCfnHttpApiCorsConfiguration(
  input: SimCfnHttpApiCorsPropertiesInput,
): SimHttpApiCorsConfiguration | undefined {
  const { resource, properties, propertyParser } = input;
  const cors = propertyParser.optionalRecord(
    resource,
    properties["CorsConfiguration"],
    "CorsConfiguration",
  );

  if (cors === undefined) {
    return undefined;
  }

  for (const name of Object.keys(cors)) {
    if (!simHttpApiCorsMembers.includes(name)) {
      resource.ignoreProperty(
        `CorsConfiguration.${name}`,
        `AWS::ApiGatewayV2::Api property CorsConfiguration.${name} is not a ` +
          `CORS configuration member, so the API is created without it`,
      );
    }
  }

  const list = (name: string): string[] | undefined =>
    propertyParser.optionalStringList(
      resource,
      Object.entries(cors).find(([member]) => member === name)?.[1],
      `CorsConfiguration.${name}`,
    );

  return {
    AllowOrigins: list("AllowOrigins"),
    AllowMethods: list("AllowMethods"),
    AllowHeaders: list("AllowHeaders"),
    ExposeHeaders: list("ExposeHeaders"),
    AllowCredentials: propertyParser.optionalBoolean(
      resource,
      cors["AllowCredentials"],
      "CorsConfiguration.AllowCredentials",
    ),
    MaxAge: maxAgeInRange(
      resource,
      propertyParser.optionalNumber(
        resource,
        cors["MaxAge"],
        "CorsConfiguration.MaxAge",
      ),
    ),
  };
}

/**
 * The `MaxAge` a template declares, recorded and left out when it is one
 * CreateApi refuses for its size. CDK's own example asks for ten days.
 */
function maxAgeInRange(
  resource: SimCfnResource,
  maxAge: number | undefined,
): number | undefined {
  if (maxAge === undefined || isSimHttpApiCorsMaxAge(maxAge)) {
    return maxAge;
  }

  resource.ignoreProperty(
    "CorsConfiguration.MaxAge",
    `AWS::ApiGatewayV2::Api property CorsConfiguration.MaxAge is ` +
      `${String(maxAge)}, and API Gateway takes -1 to 86400 seconds, so the ` +
      `API is created without it`,
  );

  return undefined;
}
