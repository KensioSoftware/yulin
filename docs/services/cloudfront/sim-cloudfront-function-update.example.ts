/**
 * Updating a CloudFront Function, and publishing the update.
 */

import {
  CreateFunctionCommand,
  DescribeFunctionCommand,
  type FunctionConfig,
  PublishFunctionCommand,
  UpdateFunctionCommand,
} from "@aws-sdk/client-cloudfront";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const simCloudFront = simAws.cloudFront();

const functionConfig: FunctionConfig = {
  Comment: "Answers 204",
  Runtime: "cloudfront-js-2.0",
};

const created = await simCloudFront.createFunction(
  new CreateFunctionCommand({
    Name: "beacon",
    FunctionConfig: functionConfig,
    FunctionCode: Buffer.from(
      "function handler(event) { return { statusCode: 204 }; }",
    ),
  }),
);
await simAws.backgroundTasksComplete();

const updated = await simCloudFront.updateFunction(
  new UpdateFunctionCommand({
    Name: "beacon",
    IfMatch: created.ETag,
    FunctionConfig: { ...functionConfig, Comment: "Answers 200" },
    FunctionCode: Buffer.from(
      "function handler(event) { return { statusCode: 200 }; }",
    ),
  }),
);

const live = new DescribeFunctionCommand({ Name: "beacon", Stage: "LIVE" });

const before = await simCloudFront.describeFunction(live);
console.log(before.FunctionSummary.FunctionConfig.Comment); // Answers 204

await simCloudFront.publishFunction(
  new PublishFunctionCommand({ Name: "beacon", IfMatch: updated.ETag }),
);

const after = await simCloudFront.describeFunction(live);
console.log(after.FunctionSummary.FunctionConfig.Comment); // Answers 200
