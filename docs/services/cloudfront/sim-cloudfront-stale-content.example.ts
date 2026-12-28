/**
 * Serving a cached page while its Origin is down.
 */

import { CreateDistributionCommand } from "@aws-sdk/client-cloudfront";
import {
  AddPermissionCommand,
  CreateFunctionCommand,
  CreateFunctionUrlConfigCommand,
} from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";
import { SimAwsHttp } from "@kensio/yulin/serve";

const simAws = new SimAws();
const simLambda = simAws.lambda();

// The page, which its Origin asks to have held for a minute.
let isDown = false;

await simLambda.createFunction(
  new CreateFunctionCommand({
    FunctionName: "page",
    Role: "arn:aws:iam::111111111111:role/PageRole",
    Code: {
      ZipFile: makeLambdaZipFileInput(() =>
        isDown
          ? { statusCode: 503, body: "Unavailable" }
          : {
              statusCode: 200,
              headers: { "cache-control": "max-age=60, stale-if-error=300" },
              body: "<h1>Welcome</h1>",
            },
      ),
    },
  }),
);

const { FunctionUrl } = await simLambda.createFunctionUrlConfig(
  new CreateFunctionUrlConfigCommand({
    FunctionName: "page",
    AuthType: "NONE",
  }),
);

for (const [StatementId, Action] of [
  ["public-url", "lambda:InvokeFunctionUrl"],
  ["public-invoke", "lambda:InvokeFunction"],
]) {
  await simLambda.addPermission(
    new AddPermissionCommand({
      FunctionName: "page",
      StatementId,
      Action,
      Principal: "*",
    }),
  );
}

const { Distribution } = await simAws.cloudFront().createDistribution(
  new CreateDistributionCommand({
    DistributionConfig: {
      CallerReference: "welcome-page",
      Comment: "Welcome page",
      Enabled: true,
      Origins: {
        Quantity: 1,
        Items: [
          {
            Id: "page-origin",
            DomainName: new URL(FunctionUrl).hostname,
            CustomOriginConfig: {
              HTTPPort: 80,
              HTTPSPort: 443,
              OriginProtocolPolicy: "https-only",
            },
          },
        ],
      },
      DefaultCacheBehavior: {
        TargetOriginId: "page-origin",
        ViewerProtocolPolicy: "allow-all",
        // CachingOptimized, one of CloudFront's managed policies.
        CachePolicyId: "658327ea-f89d-4fab-a63d-7e88639e58f6",
      },
    },
  }),
);

const http = new SimAwsHttp({ simAws });
const page = `https://${Distribution!.DomainName}/`;

const first = await http.fetch(page);
console.log(first.status); // 200

// The entry expires, and the Origin goes down.
isDown = true;
await simAws.clock().advanceBy({ seconds: 61 });

const stale = await http.fetch(page);
console.log(stale.status); // 200
console.log(await stale.text()); // <h1>Welcome</h1>

// Past stale-if-error, the failure reaches the viewer.
await simAws.clock().advanceBy({ seconds: 300 });

const failed = await http.fetch(page);
console.log(failed.status); // 503
