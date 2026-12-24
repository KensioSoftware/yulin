/**
 * Deploying what a template sets on a secret: its rotation schedule, its
 * resource policy and the database it belongs to.
 */

import { GetSecretValueCommand } from "@aws-sdk/client-secrets-manager";

import type { SimAws } from "../../src/service/aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../src/service/cloudformation/stack/sim-cfn-deployed-stack.type.js";
import type { CfnTemplateBodyRecord } from "../../src/service/cloudformation/template/sim-cfn-template.js";
import type { SimCfnTemplateValueRecord } from "../../src/service/cloudformation/template/value/sim-cfn-template-value.js";
import type { SimSecretsManagerRotationEvent } from "../../src/service/secretsmanager/index.js";
import {
  followRotationProtocol,
  rotationFunctionName,
} from "./rotation-fixture.js";

export const rotationFunctionArn = `arn:aws:lambda:us-east-1:888888888888:function:${rotationFunctionName}`;

/**
 * A template with a secret, a rotation function Secrets Manager may invoke,
 * and whatever a test sets on the secret.
 */
export function rotatableTemplate(
  resources: Record<string, SimCfnTemplateValueRecord>,
): CfnTemplateBodyRecord {
  return {
    Resources: {
      DbSecret: {
        Type: "AWS::SecretsManager::Secret",
        Properties: { Name: "db/login", SecretString: "original" },
      },
      Rotator: {
        Type: "AWS::Lambda::Function",
        Properties: {
          FunctionName: rotationFunctionName,
          Runtime: "nodejs22.x",
          Handler: "index.handler",
          Role: "arn:aws:iam::888888888888:role/Rotator",
          Code: { ZipFile: "exports.handler = async () => {};" },
        },
      },
      RotatorPermission: {
        Type: "AWS::Lambda::Permission",
        Properties: {
          FunctionName: { "Fn::GetAtt": ["Rotator", "Arn"] },
          Action: "lambda:InvokeFunction",
          Principal: "secretsmanager.amazonaws.com",
        },
      },
      ...resources,
    },
  };
}

/**
 * Deploy a template whose rotation function follows the rotation protocol.
 */
export async function deployRotatable(
  simAws: SimAws,
  template: CfnTemplateBodyRecord,
): Promise<SimCfnDeployedStack> {
  const stack = await simAws.cloudFormation().deployTemplate({
    stackName: "db-stack",
    template,
    bindings: [
      {
        logicalId: "Rotator",
        handler: async (event: SimSecretsManagerRotationEvent): Promise<void> =>
          simAws.runAs(simAws.account().rootPrincipal, async () =>
            followRotationProtocol(simAws, event),
          ),
      },
    ],
  });
  await stack.waitForDeployComplete();
  await simAws.backgroundTasksComplete();

  return stack;
}

/**
 * The value the secret of the template currently has.
 */
export async function currentSecretValue(
  simAws: SimAws,
): Promise<string | undefined> {
  const read = await simAws
    .secretsManager()
    .getSecretValue(new GetSecretValueCommand({ SecretId: "db/login" }));

  return read.SecretString;
}
