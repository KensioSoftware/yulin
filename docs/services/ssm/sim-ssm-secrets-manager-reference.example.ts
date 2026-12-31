/**
 * Reading a simulated Secrets Manager secret through Parameter Store.
 */

import { CreateSecretCommand } from "@aws-sdk/client-secrets-manager";
import { GetParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

await simAws.secretsManager().createSecret(
  new CreateSecretCommand({
    Name: "myapp/db-password",
    SecretString: "hunter2",
  }),
);

const read = await simAws.ssm().getParameter(
  new GetParameterCommand({
    Name: "/aws/reference/secretsmanager/myapp/db-password:AWSCURRENT",
    WithDecryption: true,
  }),
);

console.log(read.Parameter?.Type); // "SecureString"
console.log(read.Parameter?.Value); // "hunter2"
console.log(read.Parameter?.Selector); // ":AWSCURRENT"
console.log(read.Parameter?.SourceResult); // the secret and its metadata, as JSON
