import {
  assertFalse,
  assertIdentical,
  assertStringIncludes,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../aws/sim-aws.js";
import {
  simWafHeldWebAcl,
  simWafUnsimulatedReason,
} from "./sim-wafv2.fixture.js";
import type { SimWafStatementInput } from "./statement/sim-waf-statement.type.js";
import type { SimWafRuleInput } from "./web-acl/sim-waf-rule.type.js";
import { simWafRuleFactory } from "./web-acl/sim-waf-rule.factory.js";

const blockingRule = (statement: SimWafStatementInput): SimWafRuleInput => ({
  ...simWafRuleFactory.make({ Name: "the-rule" }),
  Statement: statement,
});

const managedRule = (
  statement: SimWafStatementInput,
  overrideAction: SimWafRuleInput["OverrideAction"],
): SimWafRuleInput => ({
  Name: "the-rule",
  Priority: 0,
  OverrideAction: overrideAction,
  Statement: statement,
  VisibilityConfig: simWafRuleFactory.make().VisibilityConfig,
});

const uriPath = {
  FieldToMatch: { UriPath: {} },
  TextTransformations: [{ Priority: 0, Type: "NONE" }],
};

const byteMatch = (fieldToMatch: object): SimWafStatementInput => ({
  ByteMatchStatement: {
    SearchString: "/",
    PositionalConstraint: "CONTAINS",
    FieldToMatch: fieldToMatch,
    TextTransformations: [{ Priority: 0, Type: "NONE" }],
  },
});

describe("SimWafV2 input it does not simulate", () => {
  it.each<[string, SimWafRuleInput, string]>([
    [
      "SQL injection detection",
      blockingRule({ SqliMatchStatement: uriPath }),
      "SqliMatchStatement",
    ],
    [
      "cross-site scripting detection",
      blockingRule({ XssMatchStatement: uriPath }),
      "XssMatchStatement",
    ],
    [
      "a rate limit on a TLS fingerprint",
      blockingRule({
        RateBasedStatement: {
          Limit: 100,
          AggregateKeyType: "CUSTOM_KEYS",
          CustomKeys: [{ JA4Fingerprint: { FallbackBehavior: "MATCH" } }],
        },
      }),
      "JA4Fingerprint",
    ],
    [
      "a TLS fingerprint",
      blockingRule(
        byteMatch({ JA4Fingerprint: { FallbackBehavior: "NO_MATCH" } }),
      ),
      "JA4Fingerprint",
    ],
    [
      "the header order",
      blockingRule(
        byteMatch({ HeaderOrder: { OversizeHandling: "CONTINUE" } }),
      ),
      "HeaderOrder",
    ],
    [
      "a JA3 fingerprint",
      blockingRule(
        byteMatch({ JA3Fingerprint: { FallbackBehavior: "NO_MATCH" } }),
      ),
      "JA3Fingerprint",
    ],
    [
      "a text transformation outside the simulated set",
      blockingRule({
        ByteMatchStatement: {
          SearchString: "/",
          PositionalConstraint: "CONTAINS",
          FieldToMatch: { UriPath: {} },
          TextTransformations: [{ Priority: 0, Type: "MD5" }],
        },
      }),
      "MD5",
    ],
    [
      "a CAPTCHA action",
      { ...blockingRule(byteMatch({ UriPath: {} })), Action: { Captcha: {} } },
      "Captcha",
    ],
    [
      "a Challenge action",
      {
        ...blockingRule(byteMatch({ UriPath: {} })),
        Action: { Challenge: {} },
      },
      "Challenge",
    ],
    [
      "a rule-level CAPTCHA configuration",
      {
        ...blockingRule(byteMatch({ UriPath: {} })),
        CaptchaConfig: { ImmunityTimeProperty: { ImmunityTime: 300 } },
      },
      "CaptchaConfig",
    ],
    [
      "Bot Control at the targeted level",
      managedRule(
        {
          ManagedRuleGroupStatement: {
            VendorName: "AWS",
            Name: "AWSManagedRulesBotControlRuleSet",
            ManagedRuleGroupConfigs: [
              {
                AWSManagedRulesBotControlRuleSet: {
                  InspectionLevel: "TARGETED",
                },
              },
            ],
          },
        },
        { Count: {} },
      ),
      "TARGETED",
    ],
    [
      "account takeover prevention",
      managedRule(
        {
          ManagedRuleGroupStatement: {
            VendorName: "AWS",
            Name: "AWSManagedRulesATPRuleSet",
          },
        },
        { None: {} },
      ),
      "AWSManagedRulesCommonRuleSet",
    ],
    [
      "a rule group from another vendor",
      managedRule(
        {
          ManagedRuleGroupStatement: {
            VendorName: "Fortinet",
            Name: "AWSManagedRulesCommonRuleSet",
          },
        },
        { None: {} },
      ),
      "Fortinet",
    ],
  ])(
    "holds a rule using %s and claims no request with it",
    async (_, rule, reason) => {
      // When a web ACL is created with a rule that blocks on something Yulin
      // does not simulate.
      const { webAcl, parts, blocked } = await simWafHeldWebAcl(
        new SimAws().wafV2(),
        {
          Rules: [rule],
        },
      );

      // Then the write succeeds and GetWebACL returns the rule as written.
      assertIdentical(webAcl.Rules[0], rule);

      // And the rule is reported by name, with the reason it claims nothing.
      assertStringIncludes(
        simWafUnsimulatedReason(parts, "Rules.the-rule"),
        reason,
      );

      // And a request it might have blocked on AWS goes through.
      assertFalse(blocked);
    },
  );
});
