import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";

/**
 * Record the `AccessLogSettings` of a WebSocket API stage, giving back the
 * properties left to read. CreateStage refuses the settings on a WebSocket API,
 * and the stage serves the same connections without its log.
 */
export function withoutSimCfnAccessLogSettings(
  resource: SimCfnResource,
  properties: SimCfnTemplateValueRecord,
): SimCfnTemplateValueRecord {
  const { AccessLogSettings: settings, ...others } = properties;

  if (settings !== undefined) {
    resource.ignoreProperty(
      "AccessLogSettings",
      "AWS::ApiGatewayV2::Stage property AccessLogSettings is not simulated " +
        "on a WebSocket API. The stage is created without an access log.",
    );
  }

  return others;
}
