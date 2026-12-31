/**
 * Pinning a reader to a labelled version of a simulated parameter.
 */

import {
  GetParameterCommand,
  GetParameterHistoryCommand,
  LabelParameterVersionCommand,
  PutParameterCommand,
} from "@aws-sdk/client-ssm";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ssm = simAws.ssm();
const name = "/myapp/prod/db-host";

await ssm.putParameter(
  new PutParameterCommand({
    Name: name,
    Type: "String",
    Value: "db.internal",
  }),
);
await ssm.labelParameterVersion(
  new LabelParameterVersionCommand({ Name: name, Labels: ["release"] }),
);
await ssm.putParameter(
  new PutParameterCommand({
    Name: name,
    Value: "db2.internal",
    Overwrite: true,
  }),
);

const released = await ssm.getParameter(
  new GetParameterCommand({ Name: `${name}:release` }),
);

console.log(released.Parameter?.Value); // "db.internal"

const history = await ssm.getParameterHistory(
  new GetParameterHistoryCommand({ Name: name }),
);

console.log(history.Parameters?.map((version) => version.Labels));
// [ [ "release" ], [] ]
