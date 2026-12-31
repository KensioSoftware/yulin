import type { SimWafClientOrigins } from "../../address/sim-waf-client-origins.js";
import { SimWafNonexistentItemException } from "../../error/sim-wafv2.error.js";
import type { SimWafInspectedRequest } from "../../evaluate/sim-waf-inspected-request.js";
import type { SimWafIpSet } from "../../ip-set/sim-waf-ip-set.js";
import type { SimWafResourceStore } from "../../resource/sim-waf-resource-store.js";
import type { SimWafMatcher } from "../sim-waf-field-match.js";
import type { SimWafFieldReader } from "../sim-waf-field-to-match.js";
import { invalidSimWafRule } from "../sim-waf-rule-refusals.js";
import {
  compileSimWafClientAddress,
  compileSimWafIpSetAddresses,
  type SimWafForwardedIpConfigInput,
  type SimWafIpSetForwardedIpConfigInput,
} from "./sim-waf-forwarded-ip.js";

/**
 * Minimal structural WAFv2 IPSetReferenceStatement.
 */
export interface SimWafIpSetReferenceStatementInput {
  readonly ARN?: string | undefined;
  readonly IPSetForwardedIPConfig?:
    | SimWafIpSetForwardedIpConfigInput
    | undefined;
}

/**
 * Minimal structural WAFv2 GeoMatchStatement.
 */
export interface SimWafGeoMatchStatementInput {
  readonly CountryCodes?: readonly string[] | undefined;
  readonly ForwardedIPConfig?: SimWafForwardedIpConfigInput | undefined;
}

/**
 * Minimal structural WAFv2 AsnMatchStatement.
 */
export interface SimWafAsnMatchStatementInput {
  readonly AsnList?: readonly number[] | undefined;
  readonly ForwardedIPConfig?: SimWafForwardedIpConfigInput | undefined;
}

/**
 * Build the matcher for a statement comparing the client address with an IP
 * set.
 *
 * The set is resolved when the rule is written, and AWS refuses an ARN naming
 * none. The ranges are read when a request arrives. A rule follows its set
 * through every UpdateIPSet.
 */
export function compileSimWafIpSetMatch(
  statement: SimWafIpSetReferenceStatementInput,
  ruleName: string,
  ipSets: SimWafResourceStore<SimWafIpSet>,
): SimWafMatcher {
  const arn = statement.ARN;

  if (arn === undefined) {
    invalidSimWafRule(ruleName, "An IPSetReferenceStatement needs an ARN");
  }

  const ipSet = ipSets.findByArn(arn);

  if (ipSet === undefined) {
    throw new SimWafNonexistentItemException(
      `AWS WAF couldn't perform the operation because your resource doesn't ` +
        `exist: the rule ${ruleName} refers to the IP set ${arn}.`,
    );
  }

  return addressMatcher(
    compileSimWafIpSetAddresses(statement.IPSetForwardedIPConfig, ruleName),
    (address) => ipSet.holds(address),
  );
}

/**
 * Build the matcher for a statement on the country a request came from.
 *
 * AWS WAF labels every request the statement looks at with its country and
 * region, whether or not the country is one the statement lists. A rule that
 * runs later can match on the region that way.
 */
export function compileSimWafGeoMatch(
  statement: SimWafGeoMatchStatementInput,
  ruleName: string,
  clientOrigins: SimWafClientOrigins,
): SimWafMatcher {
  const countries = new Set(statement.CountryCodes);
  const source =
    statement.ForwardedIPConfig === undefined ? "clientip" : "forwardedip";
  const namespace = `awswaf:${source}:geo:`;

  if (countries.size === 0) {
    invalidSimWafRule(
      ruleName,
      "A GeoMatchStatement needs at least one of CountryCodes",
    );
  }

  return addressMatcher(
    compileSimWafClientAddress(statement.ForwardedIPConfig, ruleName),
    (address, request) => {
      const { country, region } = clientOrigins.originOf(address);

      request.labels.add(`${namespace}country:${country}`);
      request.labels.add(`${namespace}region:${country}-${region}`);

      return countries.has(country);
    },
  );
}

/**
 * Build the matcher for a statement on the network a request came from.
 *
 * An address in no network it knows is in network 0 to AWS WAF, and a rule can
 * list 0 to match those.
 */
export function compileSimWafAsnMatch(
  statement: SimWafAsnMatchStatementInput,
  ruleName: string,
  clientOrigins: SimWafClientOrigins,
): SimWafMatcher {
  const networks = new Set(statement.AsnList);

  if (networks.size === 0) {
    invalidSimWafRule(
      ruleName,
      "An AsnMatchStatement needs at least one of AsnList",
    );
  }

  return addressMatcher(
    compileSimWafClientAddress(statement.ForwardedIPConfig, ruleName),
    (address) => networks.has(clientOrigins.originOf(address).asn),
  );
}

function addressMatcher(
  read: SimWafFieldReader,
  test: (address: string, request: SimWafInspectedRequest) => boolean,
): SimWafMatcher {
  return (request): boolean => {
    const content = read(request);

    return content.outcome === "inspect"
      ? content.candidates.some((address) => test(address, request))
      : content.outcome === "match";
  };
}
