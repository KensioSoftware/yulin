import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsError,
  assertTrue,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import { SimWafDeclarationError } from "../error/sim-wafv2.error.js";
import {
  simWafBrowserRequest,
  simWafWebAclDecisions,
} from "../sim-wafv2.fixture.js";
import {
  simWafManagedRuleFactory,
  simWafRuleFactory,
} from "../web-acl/sim-waf-rule.factory.js";
import type { SimWafRuleInput } from "../web-acl/sim-waf-rule.type.js";

const coreRuleSet = "AWSManagedRulesCommonRuleSet";
const knownBadInputs = "AWSManagedRulesKnownBadInputsRuleSet";
const adminProtection = "AWSManagedRulesAdminProtectionRuleSet";

/**
 * A rule running one managed rule group and counting what it decides.
 */
function countingGroup(name: string): SimWafRuleInput {
  return {
    ...simWafManagedRuleFactory.make(),
    OverrideAction: { Count: {} },
    Statement: {
      ManagedRuleGroupStatement: { VendorName: "AWS", Name: name },
    },
  };
}

function blockingGroup(name: string): SimWafRuleInput {
  return {
    ...simWafManagedRuleFactory.make({ Name: "managed" }),
    Statement: {
      ManagedRuleGroupStatement: { VendorName: "AWS", Name: name },
    },
  };
}

describe("SimWafV2 AWS managed rule groups", () => {
  it("accepts the three simulated groups", async () => {
    // Given a web ACL running all three groups at once, as a stack turning WAF
    // on tends to.
    const waf = new SimAws().wafV2();
    const decide = await simWafWebAclDecisions(waf, [
      { ...blockingGroup(coreRuleSet), Name: "core", Priority: 0 },
      { ...blockingGroup(knownBadInputs), Name: "known-bad", Priority: 1 },
      { ...blockingGroup(adminProtection), Name: "admin", Priority: 2 },
    ]);

    // When ordinary traffic reaches it.
    const decision = decide(
      simWafBrowserRequest("https://example.test/pricing"),
    );

    // Then the web ACL was created and the request went through, which is the
    // whole reason for covering these groups: a stack that turns them on
    // deploys, and its own traffic is not blocked by the rules it turned on.
    assertIdentical(decision.action, "ALLOW");
    assertArrayEmpty(decision.labels);
  });

  it("evaluates a group's rules in the order AWS documents", async () => {
    // Given the core rule set with two of its rules set to count, so the group
    // runs past both.
    const waf = new SimAws().wafV2();
    const decide = await simWafWebAclDecisions(waf, [
      {
        ...blockingGroup(coreRuleSet),
        Statement: {
          ManagedRuleGroupStatement: {
            VendorName: "AWS",
            Name: coreRuleSet,
            RuleActionOverrides: [
              { Name: "GenericLFI_URIPATH", ActionToUse: { Count: {} } },
              {
                Name: "RestrictedExtensions_URIPATH",
                ActionToUse: { Count: {} },
              },
            ],
          },
        },
      },
    ]);

    // When a request claimed by both is evaluated. The path holds a traversal
    // with an encoded slash and a restricted extension, and the extension rule
    // runs first.
    const decision = decide(
      simWafBrowserRequest("https://example.test/..%2fsecret.log"),
    );

    // Then the labels are in the order the group evaluated the rules, which is
    // AWS's order and not the order the rules read in.
    assertArrayEquals(decision.labels, [
      "awswaf:managed:aws:core-rule-set:RestrictedExtensions_URIPath",
      "awswaf:managed:aws:core-rule-set:GenericLFI_URIPath",
    ]);
  });

  it("ends a counting group at the first rule that would have blocked", async () => {
    // Given the core rule set with the group's own action set to count.
    const waf = new SimAws().wafV2();
    const decide = await simWafWebAclDecisions(waf, [
      countingGroup(coreRuleSet),
    ]);

    // When the same request is evaluated.
    const decision = decide(
      simWafBrowserRequest("https://example.test/..%2fsecret.log"),
    );

    // Then the group ended where it would have blocked. The override changes
    // what the web ACL does with the group's action, and the rules inside the
    // group run as they would without it.
    assertIdentical(decision.action, "ALLOW");
    assertArrayLength(decision.countedRuleNames, 1);
    assertArrayEquals(decision.labels, [
      "awswaf:managed:aws:core-rule-set:RestrictedExtensions_URIPath",
    ]);
  });

  it("blocks by the first rule of the group that claims a request", async () => {
    // Given the core rule set as it comes, which blocks.
    const waf = new SimAws().wafV2();
    const decide = await simWafWebAclDecisions(waf, [
      blockingGroup(coreRuleSet),
    ]);

    // When a request two of its rules claim is evaluated.
    const decision = decide(
      simWafBrowserRequest("https://example.test/..%2fsecret.log"),
    );

    // Then the first of them decided, and only its label was added: the group
    // stopped where AWS stops. The rule that decided is the web ACL's own
    // rule, since that is what the group was named by.
    assertIdentical(decision.action, "BLOCK");
    assertIdentical(decision.terminatingRuleName, "managed");
    assertArrayEquals(decision.labels, [
      "awswaf:managed:aws:core-rule-set:RestrictedExtensions_URIPath",
    ]);
  });

  it("labels a request from the group that claimed it", async () => {
    // Given the known bad inputs group and the admin protection group.
    const waf = new SimAws().wafV2();
    const decide = await simWafWebAclDecisions(waf, [
      { ...countingGroup(knownBadInputs), Name: "known-bad", Priority: 0 },
      { ...countingGroup(adminProtection), Name: "admin", Priority: 1 },
    ]);

    // When a request each of them claims is evaluated.
    const decision = decide(
      simWafBrowserRequest("https://example.test/sqlmanager/", {
        method: "PROPFIND",
      }),
    );

    // Then each label names the group it came from, so a rule tuning one group
    // can be written without reaching the other.
    assertArrayEquals(decision.labels, [
      "awswaf:managed:aws:known-bad-inputs:Propfind_Method",
      "awswaf:managed:aws:admin-protection:AdminProtection_URIPath",
    ]);
  });

  it("holds a managed rule group that is not simulated, naming the ones that are", async () => {
    // Given a web ACL naming the SQL injection group, which is not simulated,
    // ahead of a rule that blocks everything.
    const waf = new SimAws().wafV2();
    const decide = await simWafWebAclDecisions(waf, [
      { ...blockingGroup("AWSManagedRulesSQLiRuleSet"), Name: "sqli" },
      simWafRuleFactory.make({ Name: "everything", Priority: 1 }),
    ]);

    // When a request is evaluated.
    const decision = decide(simWafBrowserRequest("https://example.com/"));

    // Then the group claims nothing and the next rule decides.
    assertIdentical(decision.terminatingRuleName, "everything");

    // And the group is reported, with the groups that are simulated named
    // rather than leaving a reader to try them.
    const [part] = waf.unsimulatedParts(decision.webAclArn);

    assertNonNullable(part);
    assertIdentical(part.part, "Rules.sqli");
    assertStringIncludes(part.reason, "AWSManagedRulesSQLiRuleSet");
    assertStringIncludes(part.reason, coreRuleSet);
    assertStringIncludes(part.reason, knownBadInputs);
    assertStringIncludes(part.reason, adminProtection);
  });

  it("reports what it covers of every rule it carries", () => {
    // Given a simulated WAFv2.
    const waf = new SimAws().wafV2();

    // When the managed rules are asked what they cover.
    const rules = waf.managedRules().rules();
    const payloadGroups = new Set([
      coreRuleSet,
      knownBadInputs,
      adminProtection,
    ]);
    const declared = rules.filter(
      (rule) => payloadGroups.has(rule.group) && rule.tier === "declared",
    );

    // Then every rule of the six groups is reported with its group, its label
    // and its tier. Of the three that read the request, the rules that detect
    // nothing are the four that run AWS's own cross-site scripting detection,
    // and the three that read the caller are declared-only throughout.
    assertArrayLength(rules, 58);
    assertTrue(
      rules
        .filter((rule) => !payloadGroups.has(rule.group))
        .every((rule) => rule.tier === "declared"),
    );
    assertArrayEquals(
      declared.map((rule) => rule.name),
      [
        "CrossSiteScripting_COOKIE",
        "CrossSiteScripting_QUERYARGUMENTS",
        "CrossSiteScripting_BODY",
        "CrossSiteScripting_URIPATH",
      ],
    );
    assertIdentical(waf.managedRules().tierOf("NoUserAgent_HEADER"), "exact");
    assertIdentical(
      waf.managedRules().tierOf("GenericLFI_URIPATH"),
      "documented",
    );
    assertTrue(
      rules.every((rule) => rule.label.startsWith("awswaf:managed:aws:")),
    );
  });

  it("blocks a request a test declared a match for", async () => {
    // Given the core rule set, and a test that says the cross-site scripting
    // rule claims one path. AWS documents none of that detection, so nothing
    // here would find the payload on its own.
    const waf = new SimAws().wafV2();
    const decide = await simWafWebAclDecisions(waf, [
      blockingGroup(coreRuleSet),
    ]);

    waf.managedRules().onRequest("/search", {
      matches: ["CrossSiteScripting_QUERYARGUMENTS"],
    });

    // When a request to that path is evaluated, and one to another path.
    const attack = decide(
      simWafBrowserRequest("https://example.test/search?q=%3Cscript%3E"),
    );
    const ordinary = decide(
      simWafBrowserRequest("https://example.test/results?q=%3Cscript%3E"),
    );

    // Then the declared match blocked through the rule it named, and the same
    // payload elsewhere went through.
    assertIdentical(attack.action, "BLOCK");
    assertArrayEquals(attack.labels, [
      "awswaf:managed:aws:core-rule-set:CrossSiteScripting_QueryArguments",
    ]);
    assertIdentical(ordinary.action, "ALLOW");
  });

  it("refuses a match declared against a rule no group holds", () => {
    // Given a simulated WAFv2.
    const waf = new SimAws().wafV2();

    // When a match is declared against a rule name that is not in any group.
    const error = assertThrowsError(() => {
      waf.managedRules().onRequest("/search", {
        matches: ["CrossSiteScripting_QueryArguments"],
      });
    });

    // Then it is refused where the declaration was written, rather than
    // sitting there matching nothing. The rule names are AWS's own, and the
    // label spelling is not one of them.
    assertInstanceOf(error, SimWafDeclarationError);
    assertStringIncludes(error.message, "CrossSiteScripting_QueryArguments");
  });

  it("refuses a match declared for no path", () => {
    // Given a simulated WAFv2.
    const waf = new SimAws().wafV2();

    // When a match is declared with no path to declare it for.
    const error = assertThrowsError(() => {
      waf.managedRules().onRequest("", { matches: ["PROPFIND_METHOD"] });
    });

    // Then it is refused: a path is what the declaration is matched by.
    assertInstanceOf(error, SimWafDeclarationError);
  });
});
