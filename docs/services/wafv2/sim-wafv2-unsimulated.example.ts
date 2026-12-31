/**
 * Writing a web ACL with a rule Yulin does not evaluate.
 */

import { CreateWebACLCommand } from "@aws-sdk/client-wafv2";

import { SimAws } from "@kensio/yulin";

const waf = new SimAws().wafV2();

const visibility = {
  SampledRequestsEnabled: false,
  CloudWatchMetricsEnabled: false,
  MetricName: "site",
};

const created = await waf.createWebAcl(
  new CreateWebACLCommand({
    Name: "site-acl",
    Scope: "REGIONAL",
    DefaultAction: { Allow: {} },
    VisibilityConfig: visibility,
    Rules: [
      {
        Name: "block-injection",
        Priority: 0,
        Action: { Block: {} },
        Statement: {
          SqliMatchStatement: {
            FieldToMatch: { QueryString: {} },
            TextTransformations: [{ Priority: 0, Type: "URL_DECODE" }],
          },
        },
        VisibilityConfig: visibility,
      },
    ],
  }),
);

const [part] = waf.unsimulatedParts(created.Summary!.ARN);

// "Rules.block-injection"
console.log(part?.part);

// "Rule block-injection uses the statement kind SqliMatchStatement,
//  which Yulin does not simulate: ..."
console.log(part?.reason);
