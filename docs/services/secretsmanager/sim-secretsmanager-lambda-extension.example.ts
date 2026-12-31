/**
 * A simulated Lambda handler reading a secret from the AWS Parameters and
 * Secrets Lambda extension.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";
import { CreateSecretCommand } from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";
import { makeLambdaCodeZip } from "@kensio/yulin/lambda";

const simAws = new SimAws({ defaultRegionName: "us-east-1" });

const secret = await simAws.secretsManager().createSecret(
  new CreateSecretCommand({
    Name: "orders/api-key",
    SecretString: "example-key",
  }),
);

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "SecretReaderRole",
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
    RoleName: "SecretReaderRole",
    PolicyName: "ReadSecret",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "secretsmanager:GetSecretValue",
        Resource: secret.ARN,
      },
    }),
  }),
);

const handlerCode = `
  exports.handler = async () => {
    const response = await fetch(
      "http://localhost:2773/secretsmanager/get?secretId=orders/api-key",
      {
        headers: {
          "X-Aws-Parameters-Secrets-Token": process.env.AWS_SESSION_TOKEN,
        },
      },
    );
    const { SecretString } = await response.json();
    return SecretString;
  };
`;

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "secret-reader",
    Role: role.Role.Arn,
    Handler: "index.handler",
    Runtime: "nodejs22.x",
    // The ARN AWS publishes the extension's layer under in us-east-1.
    Layers: [
      "arn:aws:lambda:us-east-1:177933569100:layer:AWS-Parameters-and-Secrets-Lambda-Extension:171",
    ],
    Code: { ZipFile: makeLambdaCodeZip(handlerCode) },
  }),
);

await simAws.backgroundTasksComplete();

const invoked = await simAws
  .lambda()
  .invoke(new InvokeCommand({ FunctionName: "secret-reader" }));

console.log(Buffer.from(invoked.Payload ?? []).toString("utf8")); // "example-key"
