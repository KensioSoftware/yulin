import type { SimCfnResource } from "../../../cloudformation/resource/sim-cfn-resource.js";
import type { SimCfnTemplateValueRecord } from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type { SimRotateSecretCommandInput } from "../../command/rotation/rotation.command.js";
import type { SimSecretsManagerRotationRulesInput } from "../../rotation/sim-secrets-manager-rotation-rules.js";
import { SimCfnSecretsManagerPropertyParser } from "../sim-cfn-secrets-manager-property-parser.js";

const parser = new SimCfnSecretsManagerPropertyParser();

function rotationRules(
  resource: SimCfnResource,
  properties: SimCfnTemplateValueRecord,
): SimSecretsManagerRotationRulesInput | undefined {
  const rules = parser.optionalRecord(
    resource,
    properties["RotationRules"],
    "RotationRules",
  );

  return (
    rules && {
      AutomaticallyAfterDays: parser.optionalNumber(
        resource,
        rules["AutomaticallyAfterDays"],
        "RotationRules.AutomaticallyAfterDays",
      ),
      Duration: parser.optionalString(
        resource,
        rules["Duration"],
        "RotationRules.Duration",
      ),
      ScheduleExpression: parser.optionalString(
        resource,
        rules["ScheduleExpression"],
        "RotationRules.ScheduleExpression",
      ),
    }
  );
}

/**
 * The RotateSecret request an AWS::SecretsManager::RotationSchedule asks for.
 */
export function simCfnSecretsManagerRotationRequest(
  resource: SimCfnResource,
  properties: SimCfnTemplateValueRecord,
): Omit<SimRotateSecretCommandInput, "SecretId"> {
  return {
    RotationLambdaARN: parser.optionalString(
      resource,
      properties["RotationLambdaARN"],
      "RotationLambdaARN",
    ),
    RotationRules: rotationRules(resource, properties),
    RotateImmediately: parser.optionalBoolean(
      resource,
      properties["RotateImmediatelyOnUpdate"],
      "RotateImmediatelyOnUpdate",
    ),
  };
}
