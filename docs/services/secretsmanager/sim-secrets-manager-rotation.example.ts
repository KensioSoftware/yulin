/**
 * Rotating a simulated secret with a Lambda function, then again on a
 * schedule.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
} from "@aws-sdk/client-lambda";
import {
  CreateSecretCommand,
  GetSecretValueCommand,
  PutSecretValueCommand,
  RotateSecretCommand,
  UpdateSecretVersionStageCommand,
} from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import type { SimSecretsManagerRotationEvent } from "@kensio/yulin/secretsmanager";

const simAws = new SimAws();
const secretsManager = simAws.secretsManager();

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "RotatorRole",
    AssumeRolePolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Principal: { Service: "lambda.amazonaws.com" },
        Action: "sts:AssumeRole",
      },
    }),
  }),
);
await simAws.iam().putRolePolicy(
  new PutRolePolicyCommand({
    RoleName: "RotatorRole",
    PolicyName: "RotateSecrets",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "secretsmanager:*",
        Resource: "*",
      },
    }),
  }),
);

const passwords = ["password-1", "password-2"];

async function rotate(event: SimSecretsManagerRotationEvent): Promise<void> {
  const { SecretId, ClientRequestToken, Step } = event;

  switch (Step) {
    case "createSecret": {
      await secretsManager.putSecretValue(
        new PutSecretValueCommand({
          SecretId,
          ClientRequestToken,
          SecretString: passwords.shift(),
          VersionStages: ["AWSPENDING"],
        }),
      );
      break;
    }
    case "setSecret":
    case "testSecret": {
      // Change the password on the database here, then try it.
      break;
    }
    case "finishSecret": {
      const current = await secretsManager.getSecretValue(
        new GetSecretValueCommand({ SecretId }),
      );
      await secretsManager.updateSecretVersionStage(
        new UpdateSecretVersionStageCommand({
          SecretId,
          VersionStage: "AWSCURRENT",
          MoveToVersionId: ClientRequestToken,
          RemoveFromVersionId: current.VersionId,
        }),
      );
      break;
    }
  }
}

const rotator = await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "rotator",
    Role: role.Role.Arn,
    Code: { ZipFile: makeLambdaZipFileInput(rotate) },
  }),
);
await simAws.lambda().addPermission(
  new AddPermissionCommand({
    FunctionName: "rotator",
    StatementId: "AllowSecretsManager",
    Action: "lambda:InvokeFunction",
    Principal: "secretsmanager.amazonaws.com",
  }),
);

await secretsManager.createSecret(
  new CreateSecretCommand({ Name: "db-password", SecretString: "password-0" }),
);
await secretsManager.rotateSecret(
  new RotateSecretCommand({
    SecretId: "db-password",
    RotationLambdaARN: rotator.FunctionArn,
    RotationRules: { ScheduleExpression: "rate(10 days)" },
  }),
);
await simAws.backgroundTasksComplete();

const rotated = await secretsManager.getSecretValue(
  new GetSecretValueCommand({ SecretId: "db-password" }),
);
console.log(rotated.SecretString); // "password-1"

// The schedule runs on simulated time.
await simAws.clock().advanceBy({ days: 10 });

const scheduled = await secretsManager.getSecretValue(
  new GetSecretValueCommand({ SecretId: "db-password" }),
);
console.log(scheduled.SecretString); // "password-2"
