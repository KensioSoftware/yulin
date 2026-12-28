/**
 * Sending all of a simulated Lambda alias's traffic to a canary version, and
 * then promoting the canary.
 */

import {
  CreateAliasCommand,
  CreateFunctionCommand,
  InvokeCommand,
  PublishVersionCommand,
  UpdateAliasCommand,
  UpdateFunctionConfigurationCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();
const lambda = simAws.lambda();

await lambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::111111111111:role/OrdersRole",
    Code: {
      ZipFile: makeLambdaZipFileInput(
        (_event, context) => context.functionVersion,
      ),
    },
  }),
);
await simAws.backgroundTasksComplete();
await lambda.publishVersion(
  new PublishVersionCommand({ FunctionName: "orders" }),
);

// A changed function publishes as a version of its own.
await lambda.updateFunctionConfiguration(
  new UpdateFunctionConfigurationCommand({
    FunctionName: "orders",
    MemorySize: 512,
  }),
);
await simAws.backgroundTasksComplete();
await lambda.publishVersion(
  new PublishVersionCommand({ FunctionName: "orders" }),
);

await lambda.createAlias(
  new CreateAliasCommand({
    FunctionName: "orders",
    Name: "live",
    FunctionVersion: "1",
    RoutingConfig: { AdditionalVersionWeights: { "2": 1 } },
  }),
);

const canary = await lambda.invoke(
  new InvokeCommand({ FunctionName: "orders", Qualifier: "live" }),
);

// 2
console.log(canary.ExecutedVersion);

await lambda.updateAlias(
  new UpdateAliasCommand({
    FunctionName: "orders",
    Name: "live",
    FunctionVersion: "2",
    RoutingConfig: { AdditionalVersionWeights: {} },
  }),
);

await simAws.backgroundTasksComplete();
