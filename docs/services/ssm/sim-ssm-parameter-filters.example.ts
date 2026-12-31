/**
 * Finding simulated parameters by path and tag.
 */

import {
  DescribeParametersCommand,
  PutParameterCommand,
} from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ssm = simAws.ssm();

await ssm.putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/db-host",
    Type: "String",
    Value: "db.internal",
    Tags: [{ Key: "team", Value: "orders" }],
  }),
);
await ssm.putParameter(
  new PutParameterCommand({
    Name: "/myapp/prod/cache-host",
    Type: "String",
    Value: "cache.internal",
  }),
);

const described = await ssm.describeParameters(
  new DescribeParametersCommand({
    ParameterFilters: [
      { Key: "Path", Option: "Recursive", Values: ["/myapp"] },
      { Key: "tag:team", Values: ["orders"] },
    ],
  }),
);

console.log(described.Parameters?.map((parameter) => parameter.Name));
// [ "/myapp/prod/db-host" ]
