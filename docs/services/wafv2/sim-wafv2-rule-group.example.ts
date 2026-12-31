/**
 * Sharing one rule group between web ACLs, and staging one of its rules.
 */

import {
  CreateRuleGroupCommand,
  CreateWebACLCommand,
  type Rule,
} from "@aws-sdk/client-wafv2";

import { SimAws } from "@kensio/yulin";

const waf = new SimAws().wafV2();

const visibility = {
  SampledRequestsEnabled: false,
  CloudWatchMetricsEnabled: false,
  MetricName: "site",
};

const blockPath = (name: string, priority: number, path: string): Rule => ({
  Name: name,
  Priority: priority,
  Action: { Block: {} },
  Statement: {
    ByteMatchStatement: {
      FieldToMatch: { UriPath: {} },
      PositionalConstraint: "STARTS_WITH",
      SearchString: Buffer.from(path),
      TextTransformations: [{ Priority: 0, Type: "LOWERCASE" }],
    },
  },
  RuleLabels: [{ Name: name }],
  VisibilityConfig: visibility,
});

const group = await waf.createRuleGroup(
  new CreateRuleGroupCommand({
    Name: "private-paths",
    Scope: "REGIONAL",
    Capacity: 50,
    VisibilityConfig: visibility,
    Rules: [blockPath("admin", 0, "/admin"), blockPath("debug", 1, "/debug")],
  }),
);

const created = await waf.createWebAcl(
  new CreateWebACLCommand({
    Name: "site-acl",
    Scope: "REGIONAL",
    DefaultAction: { Allow: {} },
    VisibilityConfig: visibility,
    Rules: [
      {
        Name: "private-paths",
        Priority: 0,
        OverrideAction: { None: {} },
        Statement: {
          RuleGroupReferenceStatement: {
            ARN: group.Summary!.ARN,
            RuleActionOverrides: [
              { Name: "debug", ActionToUse: { Count: {} } },
            ],
          },
        },
        VisibilityConfig: visibility,
      },
    ],
  }),
);

const webAclArn = created.Summary!.ARN;

const admin = waf.evaluateRequest({
  webAclArn,
  request: new Request("https://www.example.com/admin"),
});
const debug = waf.evaluateRequest({
  webAclArn,
  request: new Request("https://www.example.com/debug"),
});

// "BLOCK" "private-paths"
console.log(admin.action, admin.terminatingRuleName);

// "ALLOW" ["awswaf:888888888888:rulegroup:private-paths:debug"]
console.log(debug.action, debug.labels);
