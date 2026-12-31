/**
 * A simulated Lambda handler reading a parameter from the AWS Parameters and
 * Secrets Lambda extension.
 */

import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";
import { PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";
import { makeLambdaCodeZip } from "@kensio/yulin/lambda";

const simAws = new SimAws({ defaultRegionName: "us-east-1" });

await simAws.ssm().putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-host",
    Type: "String",
    Value: "db.internal",
  }),
);

const role = await simAws.iam().createRole(
  new CreateRoleCommand({
    RoleName: "ExtensionReaderRole",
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
    RoleName: "ExtensionReaderRole",
    PolicyName: "ReadConfig",
    PolicyDocument: JSON.stringify({
      Version: "2012-10-17",
      Statement: {
        Effect: "Allow",
        Action: "ssm:GetParameter",
        Resource: `arn:aws:ssm:us-east-1:${simAws.defaultAccountId}:parameter/myapp/prod/*`,
      },
    }),
  }),
);

const handlerCode = `
  exports.handler = async () => {
    const name = encodeURIComponent("/myapp/prod/db-host");
    const response = await fetch(
      "http://localhost:2773/systemsmanager/parameters/get?name=" + name,
      {
        headers: {
          "X-Aws-Parameters-Secrets-Token": process.env.AWS_SESSION_TOKEN,
        },
      },
    );
    const { Parameter } = await response.json();
    return Parameter.Value;
  };
`;

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "extension-reader",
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
  .invoke(new InvokeCommand({ FunctionName: "extension-reader" }));

console.log(Buffer.from(invoked.Payload ?? []).toString("utf8")); // "db.internal"
