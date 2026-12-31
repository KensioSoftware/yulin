import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import {
  SimWafInvalidParameterException,
  SimWafNonexistentItemException,
} from "../error/sim-wafv2.error.js";
import {
  createSimWafRuleGroup,
  type SimWafRequestDecision,
  simWafPathRule,
  simWafWebAclDecisions,
} from "../sim-wafv2.fixture.js";
import type { SimWafV2 } from "../sim-wafv2.js";
import {
  simWafRuleFactory,
  simWafVisibilityConfig,
} from "../web-acl/sim-waf-rule.factory.js";
import type { SimWafRuleInput } from "../web-acl/sim-waf-rule.type.js";
import type { SimWafRuleGroupReferenceStatementInput } from "./sim-waf-rule-group.type.js";

/** A rule running a rule group, named the same in every test. */
const running = (
  statement: SimWafRuleGroupReferenceStatementInput,
  rule: Partial<SimWafRuleInput> = {},
): SimWafRuleInput => ({
  Name: "run-group",
  Priority: 0,
  OverrideAction: { None: {} },
  VisibilityConfig: simWafVisibilityConfig,
  ...rule,
  Statement: { RuleGroupReferenceStatement: statement },
});

const inserting = (name: string): object => ({
  CustomRequestHandling: { InsertHeaders: [{ Name: name, Value: "yes" }] },
});

/** One rule that counts, labels and inserts, then one that blocks. */
const groupRules: readonly SimWafRuleInput[] = [
  simWafPathRule("/", {
    Name: "watch",
    Priority: 0,
    Action: { Count: inserting("watched") },
    RuleLabels: [{ Name: "seen" }],
  }),
  simWafPathRule("/admin", {
    Name: "admin",
    Priority: 1,
    RuleLabels: [{ Name: "admin" }],
  }),
];

const get = (path: string): Request =>
  new Request(`https://example.test${path}`);

/** A web ACL running the rule group above as a statement says. */
async function runGroup(
  waf: SimWafV2,
  statement: SimWafRuleGroupReferenceStatementInput = {},
  rule: Partial<SimWafRuleInput> = {},
): Promise<SimWafRequestDecision> {
  const group = await createSimWafRuleGroup(waf, groupRules);

  return await simWafWebAclDecisions(waf, [
    running({ ARN: group.ARN, ...statement }, rule),
  ]);
}

const names = (labels: readonly string[]): readonly string[] =>
  labels.map((label) => label.split(":").at(-1) ?? "");

describe("SimWafV2 rule groups", () => {
  it("blocks by a rule inside the group", async () => {
    // Given a web ACL running a rule group.
    const decide = await runGroup(new SimAws().wafV2());

    // When requests to an admin path and to another are evaluated.
    const blocked = decide(get("/admin"));
    const allowed = decide(get("/"));

    // Then the group decided the first, under the name of the web ACL's own
    // rule. The labels carry the prefix of the group, and the header its
    // counting rule inserted reaches the origin.
    assertIdentical(blocked.action, "BLOCK");
    assertIdentical(blocked.terminatingRuleName, "run-group");
    assertArrayEquals(names(blocked.labels), ["seen", "admin"]);
    assertStringIncludes(blocked.labels[0] ?? "", ":rulegroup:group-");
    assertIdentical(allowed.action, "ALLOW");
    assertArrayEquals(allowed.countedRuleNames, ["run-group"]);
    assertIdentical(allowed.insertedHeaders[0]?.name, "x-amzn-waf-watched");
  });

  it("counts what an overridden group decides", async () => {
    // Given the group's own action overridden to count.
    const decide = await runGroup(
      new SimAws().wafV2(),
      {},
      { OverrideAction: { Count: {} } },
    );

    // Then a request it would have blocked goes on, with its labels and the
    // counted header.
    const decision = decide(get("/admin"));

    assertIdentical(decision.action, "ALLOW");
    assertArrayEquals(names(decision.labels), ["seen", "admin"]);
    assertArrayEquals(
      decision.insertedHeaders.map(({ name }) => name),
      ["x-amzn-waf-watched"],
    );
  });

  it.each<[string, SimWafRuleGroupReferenceStatementInput, string]>([
    [
      "RuleActionOverrides",
      {
        RuleActionOverrides: [{ Name: "admin", ActionToUse: { Count: {} } }],
      },
      "ALLOW",
    ],
    ["ExcludedRules", { ExcludedRules: [{ Name: "admin" }] }, "ALLOW"],
    [
      "RuleActionOverrides to Block",
      { RuleActionOverrides: [{ Name: "watch", ActionToUse: { Block: {} } }] },
      "BLOCK",
    ],
  ])("sets a rule of the group with %s", async (_, statement, action) => {
    // Given one rule given another action.
    const decide = await runGroup(new SimAws().wafV2(), statement);

    // Then that action is what it takes.
    assertIdentical(decide(get("/admin")).action, action);
  });

  it("claims nothing when no rule inside matches", async () => {
    // Given a group with one rule.
    const waf = new SimAws().wafV2();
    const group = await createSimWafRuleGroup(waf, [simWafPathRule("/admin")]);
    const decide = await simWafWebAclDecisions(waf, [
      running({ ARN: group.ARN }),
    ]);

    // Then another request leaves no trace of it.
    assertArrayEmpty(decide(get("/")).countedRuleNames);
  });

  it("matches the group's labels from outside by their full name", async () => {
    // Given two web ACLs blocking after the group on the short and on the
    // qualified name of its label.
    const waf = new SimAws().wafV2();
    const group = await createSimWafRuleGroup(waf, [
      groupRules[0] ?? {},
      {
        ...simWafRuleFactory.make({ Name: "inside", Priority: 1 }),
        Action: { Count: {} },
        RuleLabels: [{ Name: "reread" }],
        Statement: { LabelMatchStatement: { Scope: "LABEL", Key: "seen" } },
      },
    ]);
    const blockingOn = async (key: string): Promise<SimWafRequestDecision> =>
      await simWafWebAclDecisions(waf, [
        running({ ARN: group.ARN }),
        {
          ...simWafRuleFactory.make({ Priority: 1 }),
          Statement: { LabelMatchStatement: { Scope: "LABEL", Key: key } },
        },
      ]);
    const short = await blockingOn("seen");
    const qualified = await blockingOn(
      `awswaf:888888888888:rulegroup:${group.Name}:seen`,
    );

    // Then the short name is read within the web ACL, which added no such
    // label. A rule inside the group reads it within the group.
    const unmatched = short(get("/"));

    assertIdentical(unmatched.action, "ALLOW");
    assertArrayEquals(names(unmatched.labels), ["seen", "reread"]);
    assertIdentical(qualified(get("/")).action, "BLOCK");
  });

  it("reports a rule held inside the group on the web ACL", async () => {
    // Given a group with a rule the simulation does not evaluate.
    const waf = new SimAws().wafV2();
    const group = await createSimWafRuleGroup(waf, [
      simWafRuleFactory.make({
        Name: "injection",
        Statement: {
          SqliMatchStatement: { FieldToMatch: { QueryString: {} } },
        },
      }),
    ]);

    // When a web ACL runs the group.
    await simWafWebAclDecisions(waf, [running({ ARN: group.ARN })]);

    // Then the web ACL names the rule and the reason.
    const parts = waf
      .allWebAcls("REGIONAL")
      .flatMap((webAcl) => waf.unsimulatedParts(webAcl.arn));

    assertArrayLength(parts, 1);
    assertIdentical(parts[0].part, "Rules.run-group.injection");
    assertStringIncludes(parts[0].reason, "SqliMatchStatement");
  });

  it("runs the rules an update wrote", async () => {
    // Given a web ACL running a group.
    const waf = new SimAws().wafV2();
    const group = await createSimWafRuleGroup(waf, groupRules);
    const decide = await simWafWebAclDecisions(waf, [
      running({ ARN: group.ARN }),
    ]);

    // When the group is written over with no rules.
    await waf.updateRuleGroup({
      input: {
        Name: group.Name,
        Scope: "REGIONAL",
        Id: group.Id,
        LockToken: group.LockToken,
        VisibilityConfig: simWafVisibilityConfig,
      },
    });

    // Then the web ACL runs the new rules.
    assertIdentical(decide(get("/admin")).action, "ALLOW");
  });

  it("counts a rate limit apart for each web ACL", async () => {
    // Given a group holding a rate limit, run by two web ACLs.
    const waf = new SimAws().wafV2();
    const group = await createSimWafRuleGroup(waf, [
      {
        ...simWafRuleFactory.make(),
        Statement: {
          RateBasedStatement: { Limit: 10, AggregateKeyType: "IP" },
        },
      },
    ]);
    const rules = [running({ ARN: group.ARN })];
    const first = await simWafWebAclDecisions(waf, rules);
    const second = await simWafWebAclDecisions(waf, rules);

    // When one of them reaches the limit.
    for (let count = 0; count < 10; count += 1) {
      first(get("/"));
    }

    // Then the other has counted nothing.
    assertIdentical(first(get("/")).action, "BLOCK");
    assertIdentical(second(get("/")).action, "ALLOW");
  });

  it.each<[string, SimWafRuleInput]>([
    ["needs an ARN", running({})],
    [
      "takes no RuleLabels",
      running({}, { RuleLabels: [{ Name: "whole-group" }] }),
    ],
    ["OverrideAction", running({}, { Action: { Block: {} } })],
    [
      "whole of a rule's statement",
      {
        ...running({}),
        Statement: {
          RuleGroupReferenceStatement: {},
          GeoMatchStatement: { CountryCodes: ["FR"] },
        },
      },
    ],
  ])("refuses a reference AWS refuses (%s)", async (reason, rule) => {
    // When the web ACL is written.
    const error = await assertThrowsErrorAsync(async () => {
      await simWafWebAclDecisions(new SimAws().wafV2(), [rule]);
    });

    // Then it is refused.
    assertInstanceOf(error, SimWafInvalidParameterException);
    assertStringIncludes(error.message, reason);
  });

  it("refuses names that lead nowhere", async () => {
    // When a rule names a group that is not there, and when it overrides a
    // rule the group does not hold.
    const missing = await assertThrowsErrorAsync(async () => {
      await runGroup(new SimAws().wafV2(), { ARN: "arn:aws:wafv2:other" });
    });
    const unknown = await assertThrowsErrorAsync(async () => {
      await runGroup(new SimAws().wafV2(), {
        ExcludedRules: [{ Name: "admins" }],
      });
    });

    // Then each is refused. An override that reached no rule would leave the
    // one it meant blocking.
    assertInstanceOf(missing, SimWafNonexistentItemException);
    assertStringIncludes(unknown.message, "no rule named admins");
  });
});
