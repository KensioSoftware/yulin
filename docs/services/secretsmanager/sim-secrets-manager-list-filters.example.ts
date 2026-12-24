/**
 * Finding simulated secrets by name and tag.
 */

import {
  CreateSecretCommand,
  ListSecretsCommand,
} from "@aws-sdk/client-secrets-manager";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const secretsManager = simAws.secretsManager();

for (const name of ["prod/db", "prod/api", "staging/db"]) {
  await secretsManager.createSecret(
    new CreateSecretCommand({
      Name: name,
      SecretString: "hunter2",
      Tags: [{ Key: "team", Value: "payments" }],
    }),
  );
}

const listed = await secretsManager.listSecrets(
  new ListSecretsCommand({
    Filters: [
      { Key: "name", Values: ["prod/"] },
      { Key: "tag-value", Values: ["payments"] },
    ],
    SortBy: "name",
    SortOrder: "asc",
  }),
);

console.log(listed.SecretList?.map((secret) => secret.Name)); // ["prod/api", "prod/db"]
