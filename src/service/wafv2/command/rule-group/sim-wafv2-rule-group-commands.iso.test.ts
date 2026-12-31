import {
  CreateRuleGroupCommand,
  DeleteRuleGroupCommand,
  GetRuleGroupCommand,
  ListRuleGroupsCommand,
  UpdateRuleGroupCommand,
  WAFV2Client,
} from "@aws-sdk/client-wafv2";
import {
  assertArrayEquals,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertObjectMatches,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimSdk } from "../../../../sdk/index.js";
import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimWafAssociatedItemException,
  SimWafInvalidParameterException,
  SimWafNonexistentItemException,
} from "../../error/sim-wafv2.error.js";
import { simWafCreateRuleGroupFactory } from "../../rule-group/sim-waf-rule-group.factory.js";
import {
  createSimWafIpSet,
  createSimWafRuleGroup,
  createSimWafWebAcl,
  simWafRuleGroupRule,
  simWafPathRule,
} from "../../sim-wafv2.fixture.js";
import {
  simWafRuleFactory,
  simWafVisibilityConfig,
} from "../../web-acl/sim-waf-rule.factory.js";
import { simWafCreateWebAclFactory } from "../web-acl/sim-waf-create-web-acl.factory.js";

describe("SimWafV2 rule group commands", () => {
  it("creates, reads, updates, lists and deletes through the SDK", async () => {
    // Given an intercepted SDK client.
    const simAws = new SimAws();
    using simSdk = new SimSdk({ simAws });
    simSdk.intercept(WAFV2Client);
    const client = new WAFV2Client({ region: "eu-west-2" });
    const key = { Name: "shared", Scope: "REGIONAL" } as const;
    const created = await client.send(
      new CreateRuleGroupCommand({
        ...key,
        Capacity: 10,
        Description: "Shared rules",
        VisibilityConfig: simWafVisibilityConfig,
        Rules: [
          {
            Name: "on-label",
            Priority: 0,
            Action: { Count: {} },
            RuleLabels: [{ Name: "seen" }],
            Statement: {
              LabelMatchStatement: { Scope: "LABEL", Key: "team:api" },
            },
            VisibilityConfig: simWafVisibilityConfig,
          },
        ],
      }),
    );
    const Id = created.Summary?.Id;

    // When it is read by ARN.
    const read = await client.send(
      new GetRuleGroupCommand({ ARN: created.Summary?.ARN }),
    );
    const LabelNamespace = "awswaf:888888888888:rulegroup:shared:";

    // Then it reports what it was written with and the labels it uses.
    assertObjectMatches(read.RuleGroup ?? {}, {
      Name: "shared",
      Capacity: 10,
      Description: "Shared rules",
      LabelNamespace,
      AvailableLabels: [{ Name: `${LabelNamespace}seen` }],
      ConsumedLabels: [{ Name: `${LabelNamespace}team:api` }],
    });

    // And an update hands out a new lock token, which a delete then needs.
    const updated = await client.send(
      new UpdateRuleGroupCommand({
        ...key,
        Id,
        LockToken: read.LockToken,
        VisibilityConfig: simWafVisibilityConfig,
      }),
    );
    const listed = await client.send(
      new ListRuleGroupsCommand({ Scope: "REGIONAL" }),
    );
    assertArrayEquals(
      (listed.RuleGroups ?? []).map(({ Name }) => Name),
      ["shared"],
    );

    await client.send(
      new DeleteRuleGroupCommand({
        ...key,
        Id,
        LockToken: updated.NextLockToken,
      }),
    );
    const left = await client.send(
      new ListRuleGroupsCommand({ Scope: "REGIONAL" }),
    );
    assertIdentical(left.RuleGroups?.length, 0);
  });

  it("holds a rule it cannot evaluate and charges the declared capacity", async () => {
    // Given a group with a rule on SQL injection, run by a web ACL.
    const waf = new SimAws().wafV2();
    const group = await createSimWafRuleGroup(waf, [
      {
        ...simWafRuleFactory.make({ Name: "sqli" }),
        Statement: {
          SqliMatchStatement: {
            FieldToMatch: { QueryString: {} },
            TextTransformations: [{ Priority: 0, Type: "NONE" }],
          },
        },
      },
    ]);
    const webAcl = await createSimWafWebAcl(
      waf,
      simWafCreateWebAclFactory.make({
        Rules: [simWafRuleGroupRule(group.ARN)],
      }),
    );

    // Then the group reports the rule, and the web ACL costs the capacity the
    // group was created with.
    const held = waf.findRuleGroupByArn(group.ARN);

    assertNonNullable(held);
    assertArrayEquals(
      held.unsimulated.map(({ part }) => part),
      ["Rules.sqli"],
    );
    assertIdentical(waf.findWebAclByArn(webAcl.ARN)?.capacity, 50);
  });

  it("refuses a capacity under one and a group inside a group", async () => {
    // Given a rule group.
    const waf = new SimAws().wafV2();
    const inner = await createSimWafRuleGroup(waf, []);

    // When one is created with no capacity, and when one runs another.
    const capacity = await assertThrowsErrorAsync(async () =>
      waf.createRuleGroup({
        input: simWafCreateRuleGroupFactory.make({ Capacity: 0 }),
      }),
    );
    const nested = await assertThrowsErrorAsync(async () =>
      createSimWafRuleGroup(waf, [simWafRuleGroupRule(inner.ARN)]),
    );

    // Then both are refused.
    assertInstanceOf(capacity, SimWafInvalidParameterException);
    assertStringIncludes(nested.message, "cannot hold a rule that names");
  });

  it("reads a copy of a group in its own account and Region", async () => {
    // Given a rule group.
    const waf = new SimAws().wafV2();
    const { ARN } = await createSimWafRuleGroup(waf, [
      simWafPathRule("/admin", { Name: "admin" }),
    ]);

    // When what was read is changed, and when the ARN names another Region.
    const read = await waf.getRuleGroup({ input: { ARN } });
    Object.assign(read.RuleGroup?.Rules[0] ?? {}, { Name: "changed" });
    const elsewhere = await assertThrowsErrorAsync(async () =>
      waf.getRuleGroup({
        input: { ARN: ARN.replace(/wafv2:[^:]+/u, "wafv2:ap-south-1") },
      }),
    );

    // Then the group is as it was, and the other ARN is refused.
    const again = await waf.getRuleGroup({ input: { ARN } });

    assertIdentical(again.RuleGroup?.Rules[0]?.Name, "admin");
    assertInstanceOf(elsewhere, SimWafInvalidParameterException);
  });

  it("refuses a REGIONAL group in a CLOUDFRONT web ACL", async () => {
    // Given a REGIONAL rule group in the Region CLOUDFRONT resources are in.
    const waf = new SimAws({ defaultRegionName: "us-east-1" }).wafV2();
    const group = await createSimWafRuleGroup(waf, []);

    // When a CLOUDFRONT web ACL runs it.
    const error = await assertThrowsErrorAsync(async () =>
      createSimWafWebAcl(
        waf,
        simWafCreateWebAclFactory.make({
          Scope: "CLOUDFRONT",
          Rules: [simWafRuleGroupRule(group.ARN)],
        }),
      ),
    );

    // Then it is refused, since a rule uses resources of its own scope.
    assertInstanceOf(error, SimWafNonexistentItemException);
    assertStringIncludes(error.message, "the CLOUDFRONT scope has none");
  });

  it("keeps what a rule still names", async () => {
    // Given an IP set read inside a statement of a rule group, and a web ACL
    // running the group.
    const waf = new SimAws().wafV2();
    const setArn = await createSimWafIpSet(waf, []);
    const group = await createSimWafRuleGroup(waf, [
      simWafPathRule("/", { Priority: 1 }),
      {
        ...simWafRuleFactory.make(),
        Statement: {
          NotStatement: {
            Statement: { IPSetReferenceStatement: { ARN: setArn } },
          },
        },
      },
    ]);
    await createSimWafWebAcl(
      waf,
      simWafCreateWebAclFactory.make({
        Rules: [simWafRuleGroupRule(group.ARN)],
      }),
    );
    const set = waf.findIpSetByArn(setArn);

    // When each is deleted.
    const refusals = await Promise.all([
      assertThrowsErrorAsync(async () =>
        waf.deleteIpSet({
          input: {
            Name: set?.name,
            Scope: "REGIONAL",
            Id: set?.id,
            LockToken: set?.lockToken,
          },
        }),
      ),
      assertThrowsErrorAsync(async () =>
        waf.deleteRuleGroup({
          input: {
            Name: group.Name,
            Scope: "REGIONAL",
            Id: group.Id,
            LockToken: group.LockToken,
          },
        }),
      ),
    ]);

    // Then both stay.
    for (const refusal of refusals) {
      assertInstanceOf(refusal, SimWafAssociatedItemException);
    }
  });
});
