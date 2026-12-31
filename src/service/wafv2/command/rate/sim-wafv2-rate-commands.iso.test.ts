import { GetRateBasedStatementManagedKeysCommand } from "@aws-sdk/client-wafv2";
import {
  assertArrayEquals,
  assertInstanceOf,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimWafNonexistentItemException,
  SimWafUnsupportedAggregateKeyTypeException,
} from "../../error/sim-wafv2.error.js";
import {
  createSimWafRuleGroup,
  createSimWafWebAcl,
} from "../../sim-wafv2.fixture.js";
import type { SimWafV2 } from "../../sim-wafv2.js";
import {
  simWafRuleFactory,
  simWafVisibilityConfig,
} from "../../web-acl/sim-waf-rule.factory.js";
import type { SimWafRuleInput } from "../../web-acl/sim-waf-rule.type.js";
import { simWafCreateWebAclFactory } from "../web-acl/sim-waf-create-web-acl.factory.js";

const rateRule: SimWafRuleInput = {
  ...simWafRuleFactory.make({ Name: "rate" }),
  Statement: { RateBasedStatement: { Limit: 10, AggregateKeyType: "IP" } },
};

/**
 * A web ACL with a rule counting by address, and a way to read what one of its
 * rules is limiting after two clients have gone over.
 */
async function limitedKeys(
  waf: SimWafV2,
  rule: SimWafRuleInput,
): Promise<
  (
    ruleName: string,
    groupRuleName?: string,
  ) => ReturnType<SimWafV2["getRateBasedStatementManagedKeys"]>
> {
  const webAcl = await createSimWafWebAcl(
    waf,
    simWafCreateWebAclFactory.make({ Rules: [rule] }),
  );

  for (const sourceIp of ["203.0.113.1", "2001:db8::1", "203.0.113.2"]) {
    const sent = sourceIp === "203.0.113.2" ? 10 : 11;

    for (let count = 0; count < sent; count += 1) {
      waf.evaluateRequest({
        webAclArn: webAcl.ARN,
        sourceIp,
        request: new Request("https://example.test/"),
      });
    }
  }

  return async (RuleName, RuleGroupRuleName) =>
    await waf.getRateBasedStatementManagedKeys(
      new GetRateBasedStatementManagedKeysCommand({
        Scope: "REGIONAL",
        WebACLName: webAcl.Name,
        WebACLId: webAcl.Id,
        RuleName,
        ...(RuleGroupRuleName !== undefined && { RuleGroupRuleName }),
      }),
    );
}

describe("SimWafV2 GetRateBasedStatementManagedKeys", () => {
  it("lists the addresses a rule is limiting until the window passes", async () => {
    // Given two clients over a limit and one at it.
    const simAws = new SimAws();
    const keys = await limitedKeys(simAws.wafV2(), rateRule);

    // When the limited addresses are read, and read again after the window.
    const limited = await keys("rate");
    await simAws.clock().advanceBy({ seconds: 301 });
    const later = await keys("rate");

    // Then the two over the limit were listed by address version, and are
    // gone once their requests leave the window.
    assertArrayEquals(limited.ManagedKeysIPV4?.Addresses ?? [], [
      "203.0.113.1/32",
    ]);
    assertArrayEquals(limited.ManagedKeysIPV6?.Addresses ?? [], [
      "2001:db8::1/128",
    ]);
    assertArrayEquals(later.ManagedKeysIPV4?.Addresses ?? [], []);
  });

  it("reads a rule inside a rule group by the rule that runs it", async () => {
    // Given a rule group holding the rate limit.
    const waf = new SimAws().wafV2();
    const group = await createSimWafRuleGroup(waf, [rateRule]);
    const keys = await limitedKeys(waf, {
      Name: "run-group",
      Priority: 0,
      OverrideAction: { None: {} },
      Statement: { RuleGroupReferenceStatement: { ARN: group.ARN } },
      VisibilityConfig: simWafVisibilityConfig,
    });

    // Then the web ACL's own count for the group is what is listed.
    const limited = await keys("rate", "run-group");

    assertArrayEquals(limited.ManagedKeysIPV4?.Addresses ?? [], [
      "203.0.113.1/32",
    ]);
  });

  it("refuses a rule with no addresses to list", async () => {
    // Given a rule that is no rate limit.
    const keys = await limitedKeys(
      new SimAws().wafV2(),
      simWafRuleFactory.make({ Name: "everything" }),
    );

    // When it is read, and when a rule that is not there is.
    const unsupported = await assertThrowsErrorAsync(async () =>
      keys("everything"),
    );
    const missing = await assertThrowsErrorAsync(async () => keys("rate"));

    // Then each is refused with AWS's own error.
    assertInstanceOf(unsupported, SimWafUnsupportedAggregateKeyTypeException);
    assertInstanceOf(missing, SimWafNonexistentItemException);
  });
});
