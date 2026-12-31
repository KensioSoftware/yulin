/**
 * Telling the origin which of a web ACL's checks a request matched.
 */

import { CreateWebACLCommand } from "@aws-sdk/client-wafv2";

import { SimAws } from "@kensio/yulin";

const waf = new SimAws({ defaultAccountId: "111111111111" }).wafV2();

const visibility = {
  SampledRequestsEnabled: false,
  CloudWatchMetricsEnabled: false,
  MetricName: "site",
};

const created = await waf.createWebAcl(
  new CreateWebACLCommand({
    Name: "site-acl",
    Scope: "REGIONAL",
    DefaultAction: {
      Allow: {
        CustomRequestHandling: {
          InsertHeaders: [
            {
              Name: "signals",
              Value: `\${awswaf:111111111111:webacl:site-acl:}`,
            },
          ],
        },
      },
    },
    VisibilityConfig: visibility,
    Rules: [
      {
        Name: "watch-curl",
        Priority: 0,
        Action: { Count: {} },
        RuleLabels: [{ Name: "client:curl" }],
        Statement: {
          ByteMatchStatement: {
            FieldToMatch: { SingleHeader: { Name: "user-agent" } },
            PositionalConstraint: "STARTS_WITH",
            SearchString: Buffer.from("curl/"),
            TextTransformations: [{ Priority: 0, Type: "NONE" }],
          },
        },
        VisibilityConfig: visibility,
      },
    ],
  }),
);

const decision = waf.evaluateRequest({
  webAclArn: created.Summary!.ARN,
  request: new Request("https://www.example.com/", {
    headers: { "user-agent": "curl/8.5.0" },
  }),
});

// [{ name: "x-amzn-waf-signals", value: "client:curl" }]
console.log(decision.insertedHeaders);
