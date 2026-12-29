import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";

/**
 * The properties that change how an HTTP API Lambda authorizer is asked, and
 * leave a WebSocket API's the same.
 */
const httpApiProperties = new Set([
  "AuthorizerPayloadFormatVersion",
  "AuthorizerResultTtlInSeconds",
  "EnableSimpleResponses",
]);

/**
 * Record the HTTP API options of a WebSocket API authorizer, giving back the
 * properties left to read. CreateAuthorizer refuses them on a WebSocket API.
 * The function is still asked about every client without them, and a client
 * needs a policy that allows it.
 */
export function withoutSimCfnHttpApiAuthorizerOptions(
  resource: SimCfnResource,
  properties: SimCfnTemplateValueRecord,
): SimCfnTemplateValueRecord {
  return Object.fromEntries(
    Object.entries(properties).filter(([name]) => {
      if (!httpApiProperties.has(name)) {
        return true;
      }

      resource.ignoreProperty(
        name,
        `AWS::ApiGatewayV2::Authorizer property ${name} is documented for ` +
          `HTTP APIs only. The WebSocket API authorizer is created without it.`,
      );

      return false;
    }),
  );
}
