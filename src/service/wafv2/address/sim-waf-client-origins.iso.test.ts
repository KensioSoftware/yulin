import {
  assertArrayEmpty,
  assertArrayEquals,
  assertIdentical,
  assertInstanceOf,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsError,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimAws } from "../../aws/sim-aws.js";
import { SimWafDeclarationError } from "../error/sim-wafv2.error.js";
import { simWafClientDecisions } from "../sim-wafv2.fixture.js";
import {
  type SimWafClientOriginDeclaration,
  SimWafClientOrigins,
} from "./sim-waf-client-origins.js";

describe("SimWafV2 client origins", () => {
  it("blocks the countries a rule lists", async () => {
    // Given a rule blocking one country, and clients declared in two.
    const waf = new SimAws().wafV2();
    waf.clientOrigins().onAddress("203.0.113.0/24", { country: "FR" });
    waf.clientOrigins().onAddress("198.51.100.7", { country: "GB" });
    const decide = await simWafClientDecisions(waf, {
      GeoMatchStatement: { CountryCodes: ["FR"] },
    });

    // When a request arrives from each.
    const listed = decide("203.0.113.9");
    const other = decide("198.51.100.7");

    // Then only the listed country is blocked. Both requests are labelled with
    // where they came from.
    assertIdentical(listed.action, "BLOCK");
    assertIdentical(other.action, "ALLOW");
    assertArrayEquals(other.labels, [
      "awswaf:clientip:geo:country:GB",
      "awswaf:clientip:geo:region:GB-XX",
    ]);
  });

  it("labels a request with the region of its client", async () => {
    // Given a client in Texas, read from a forwarding header.
    const waf = new SimAws().wafV2();
    waf
      .clientOrigins()
      .onAddress("203.0.113.9", { country: "US", region: "TX" });
    const decide = await simWafClientDecisions(waf, {
      GeoMatchStatement: {
        CountryCodes: ["CA"],
        ForwardedIPConfig: {
          HeaderName: "X-Forwarded-For",
          FallbackBehavior: "NO_MATCH",
        },
      },
    });

    // When a proxy passes the request on.
    const decision = decide("127.0.0.1", { "x-forwarded-for": "203.0.113.9" });

    // Then the labels say the country came from the header.
    assertArrayEquals(decision.labels, [
      "awswaf:forwardedip:geo:country:US",
      "awswaf:forwardedip:geo:region:US-TX",
    ]);
  });

  it("blocks the networks a rule lists", async () => {
    // Given a rule on one network and on the addresses in no known network.
    const waf = new SimAws().wafV2();
    waf.clientOrigins().onAddress("203.0.113.0/24", { asn: 64_500 });
    waf.clientOrigins().onAddress("198.51.100.0/24", { asn: 64_501 });
    const decide = await simWafClientDecisions(waf, {
      AsnMatchStatement: { AsnList: [64_500, 0] },
    });

    // Then the listed network and the unmapped address are blocked.
    assertIdentical(decide("203.0.113.9").action, "BLOCK");
    assertIdentical(decide("127.0.0.1").action, "BLOCK");
    assertIdentical(decide("198.51.100.9").action, "ALLOW");
    assertArrayEmpty(decide("198.51.100.9").labels);
  });

  it("reads the narrowest declaration holding an address", () => {
    // Given one address declared apart from the range around it.
    const origins = new SimWafClientOrigins();
    origins.onAddress("203.0.113.9", { country: "GB" });
    origins.onAddress("203.0.113.0/24", { country: "FR", asn: 64_500 });

    // Then the address has its own declaration, and an address outside both
    // has the values AWS gives one it cannot place.
    assertObjectEquals(origins.originOf("203.0.113.9"), {
      country: "GB",
      region: "XX",
      asn: 0,
    });
    assertIdentical(origins.originOf("203.0.113.10").country, "FR");
    assertIdentical(origins.originOf("192.0.2.1").country, "XX");
  });

  it("replaces a declaration of the same range written another way", () => {
    // Given an address declared alone and then as a range of one.
    const origins = new SimWafClientOrigins();
    origins.onAddress("203.0.113.9", { country: "GB" });
    origins.onAddress("203.0.113.9/32", { country: "FR" });

    // Then the later declaration decides.
    assertIdentical(origins.originOf("203.0.113.9").country, "FR");
  });

  it.each<[string, SimWafClientOriginDeclaration]>([
    ["ISO 3166-1", { country: "gb" }],
    ["ISO 3166-2", { country: "US", region: "US-TX" }],
    ["needs the country", { region: "TX" }],
    ["ASN", { asn: -1 }],
  ])("refuses a declaration no rule could match (%s)", (reason, declared) => {
    // When an address is declared with a value AWS never gives.
    const error = assertThrowsError(() => {
      new SimWafClientOrigins().onAddress("203.0.113.9", declared);
    });

    // Then the declaration is refused where it was made.
    assertInstanceOf(error, SimWafDeclarationError);
    assertStringIncludes(error.message, reason);
  });
});
