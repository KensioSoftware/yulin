/**
 * Searching the JSON logs of a simulated Lambda function.
 */

import { FilterLogEventsCommand } from "@aws-sdk/client-cloudwatch-logs";
import { CreateFunctionCommand, InvokeCommand } from "@aws-sdk/client-lambda";

import { SimAws } from "@kensio/yulin";
import { makeLambdaZipFileInput } from "@kensio/yulin/lambda";

const simAws = new SimAws();

await simAws.lambda().createFunction(
  new CreateFunctionCommand({
    FunctionName: "orders",
    Role: "arn:aws:iam::111111111111:role/OrdersRole",
    LoggingConfig: {
      LogFormat: "JSON",
      LogGroup: "/shop/services",
      ApplicationLogLevel: "WARN",
    },
    Code: {
      ZipFile: makeLambdaZipFileInput(() => {
        console.log("starting");
        console.warn({ orderId: "order-1", items: 0 });
      }),
    },
  }),
);

await simAws.lambda().invoke(new InvokeCommand({ FunctionName: "orders" }));

const found = await simAws.logs().filterLogEvents(
  new FilterLogEventsCommand({
    logGroupName: "/shop/services",
    filterPattern: '{ $.message.orderId = "order-1" }',
  }),
);

// {"timestamp":"...","level":"WARN","requestId":"...","message":{"orderId":"order-1","items":0}}
console.log(found.events?.at(0)?.message);

await simAws.backgroundTasksComplete();
