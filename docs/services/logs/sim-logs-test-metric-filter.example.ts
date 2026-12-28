/**
 * Trying a space-delimited filter pattern against two access log lines.
 */

import { TestMetricFilterCommand } from "@aws-sdk/client-cloudwatch-logs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();

const { matches } = await simAws.logs().testMetricFilter(
  new TestMetricFilterCommand({
    filterPattern: "[ip, request, status = 5*, bytes]",
    logEventMessages: [
      '127.0.0.1 "GET /orders HTTP/1.1" 200 512',
      '127.0.0.1 "GET /orders HTTP/1.1" 503 48',
    ],
  }),
);

// 1, the position of the second message.
console.log(matches?.[0]?.eventNumber);

// { $ip: "127.0.0.1", $request: "GET /orders HTTP/1.1", $status: "503", $bytes: "48" }
console.log(matches?.[0]?.extractedValues);
