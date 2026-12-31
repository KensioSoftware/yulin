import {
  assertIdentical,
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../../aws/sim-aws.js";
import {
  SimWafInvalidParameterException,
  SimWafNonexistentItemException,
} from "../../error/sim-wafv2.error.js";
import {
  createSimWafIpSet,
  simWafClientDecisions,
} from "../../sim-wafv2.fixture.js";
import type { SimWafStatementInput } from "../sim-waf-statement.type.js";

const office = "203.0.113.9";
const elsewhere = "198.51.100.7";

describe("SimWafV2 statements on the client address", () => {
  it("matches the addresses in an IP set and follows its updates", async () => {
    // Given a rule blocking the addresses in a set.
    const waf = new SimAws().wafV2();
    const arn = await createSimWafIpSet(waf, ["203.0.113.0/24"]);
    const decide = await simWafClientDecisions(waf, {
      IPSetReferenceStatement: { ARN: arn },
    });

    assertIdentical(decide(office).action, "BLOCK");
    assertIdentical(decide(elsewhere).action, "ALLOW");

    // When the set is written over.
    const { IPSets: sets } = await waf.listIpSets({
      input: { Scope: "REGIONAL" },
    });
    const set = sets?.[0];
    await waf.updateIpSet({
      input: {
        Name: set?.Name,
        Id: set?.Id,
        LockToken: set?.LockToken,
        Scope: "REGIONAL",
        Addresses: [`${elsewhere}/32`],
      },
    });

    // Then the rule reads the new addresses.
    assertIdentical(decide(office).action, "ALLOW");
    assertIdentical(decide(elsewhere).action, "BLOCK");
  });

  it.each<[string, string, string]>([
    ["FIRST", `${office}, ${elsewhere}`, "BLOCK"],
    ["FIRST", `${elsewhere}, ${office}`, "ALLOW"],
    ["LAST", `${elsewhere}, ${office}`, "BLOCK"],
    ["LAST", `${office}, ${elsewhere}`, "ALLOW"],
    ["ANY", `${elsewhere}, ${office}, ${elsewhere}`, "BLOCK"],
    [
      "ANY",
      [office, ...Array.from({ length: 10 }, () => elsewhere)].join(","),
      "ALLOW",
    ],
  ])(
    "reads the %s address of the header %s",
    async (Position, sent, action) => {
      // Given a rule reading a set from a forwarding header.
      const waf = new SimAws().wafV2();
      const decide = await simWafClientDecisions(waf, {
        IPSetReferenceStatement: {
          ARN: await createSimWafIpSet(waf, [`${office}/32`]),
          IPSetForwardedIPConfig: {
            HeaderName: "X-Forwarded-For",
            FallbackBehavior: "NO_MATCH",
            Position,
          },
        },
      });

      // Then the address at that position decides. ANY stops at the last ten.
      assertIdentical(
        decide(elsewhere, { "x-forwarded-for": sent }).action,
        action,
      );
    },
  );

  it.each([
    ["MATCH", "BLOCK"],
    ["NO_MATCH", "ALLOW"],
  ])("falls back to %s for a malformed address", async (fallback, action) => {
    // Given a rule on a country, reading the address from a header.
    const decide = await simWafClientDecisions(new SimAws().wafV2(), {
      GeoMatchStatement: {
        CountryCodes: ["FR"],
        ForwardedIPConfig: {
          HeaderName: "X-Forwarded-For",
          FallbackBehavior: fallback,
        },
      },
    });

    // Then a header with no address in it takes the fallback.
    assertIdentical(
      decide(office, { "x-forwarded-for": "unknown" }).action,
      action,
    );
  });

  it("does not match a request without the header", async () => {
    // Given a statement on a forwarded address that falls back to a match.
    const waf = new SimAws().wafV2();
    const statement: SimWafStatementInput = {
      IPSetReferenceStatement: {
        ARN: await createSimWafIpSet(waf, [`${office}/32`]),
        IPSetForwardedIPConfig: {
          HeaderName: "X-Forwarded-For",
          FallbackBehavior: "MATCH",
          Position: "FIRST",
        },
      },
    };

    // When it is a rule's whole statement, and when others surround it.
    const alone = await simWafClientDecisions(waf, statement);
    const inverted = await simWafClientDecisions(waf, {
      NotStatement: { Statement: statement },
    });
    const joined = await simWafClientDecisions(waf, {
      OrStatement: {
        Statements: [statement, { NotStatement: { Statement: statement } }],
      },
    });

    // Then the missing header is no match, and the statements around it decide
    // from that.
    assertIdentical(alone(elsewhere).action, "ALLOW");
    assertIdentical(inverted(elsewhere).action, "BLOCK");
    assertIdentical(joined(elsewhere).action, "BLOCK");
  });

  it.each<[string, SimWafStatementInput]>([
    ["needs an ARN", { IPSetReferenceStatement: {} }],
    ["CountryCodes", { GeoMatchStatement: { CountryCodes: [] } }],
    ["AsnList", { AsnMatchStatement: {} }],
    [
      "HeaderName",
      {
        GeoMatchStatement: {
          CountryCodes: ["FR"],
          ForwardedIPConfig: { FallbackBehavior: "MATCH" },
        },
      },
    ],
    [
      "MATCH or NO_MATCH",
      {
        AsnMatchStatement: {
          AsnList: [1],
          ForwardedIPConfig: { HeaderName: "X-Forwarded-For" },
        },
      },
    ],
  ])("refuses a statement missing something (%s)", async (part, statement) => {
    // When the web ACL is written.
    const error = await assertThrowsErrorAsync(async () => {
      await simWafClientDecisions(new SimAws().wafV2(), statement);
    });

    // Then it is refused as AWS refuses it.
    assertInstanceOf(error, SimWafInvalidParameterException);
    assertStringIncludes(error.message, part);
  });

  it("refuses an IP set that is not there and a position that is not one", async () => {
    // Given a set.
    const waf = new SimAws().wafV2();
    const arn = await createSimWafIpSet(waf, []);

    // When a rule names another set, and when it reads the middle address.
    const missing = await assertThrowsErrorAsync(async () => {
      await simWafClientDecisions(waf, {
        IPSetReferenceStatement: { ARN: `${arn}-other` },
      });
    });
    const position = await assertThrowsErrorAsync(async () => {
      await simWafClientDecisions(waf, {
        IPSetReferenceStatement: {
          ARN: arn,
          IPSetForwardedIPConfig: { Position: "MIDDLE" },
        },
      });
    });

    // Then both are refused.
    assertInstanceOf(missing, SimWafNonexistentItemException);
    assertStringIncludes(position.message, "FIRST, LAST or ANY");
  });
});
