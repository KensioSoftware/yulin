/**
 * Refusing a value that breaks the pattern its simulated parameter has.
 */

import { PutParameterCommand } from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ssm = simAws.ssm();

await ssm.putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-port",
    Type: "String",
    DataType: "integer",
    AllowedPattern: "[0-9]{4,5}",
    Value: "5432",
  }),
);

try {
  await ssm.putParameter(
    new PutParameterCommand({
      Name: "/myapp/prod/db-port",
      Value: "80",
      Overwrite: true,
    }),
  );
} catch (error) {
  console.log((error as Error).name); // "ParameterPatternMismatchException"
}
