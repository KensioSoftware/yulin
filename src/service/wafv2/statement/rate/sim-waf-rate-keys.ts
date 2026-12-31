import { simWafCanonicalAddress } from "../../address/sim-waf-canonical-address.js";
import type { SimWafInspectedRequest } from "../../evaluate/sim-waf-inspected-request.js";
import {
  compileSimWafClientAddress,
  type SimWafForwardedIpConfigInput,
} from "../address/sim-waf-forwarded-ip.js";
import type { SimWafRateAggregation } from "../sim-waf-rate-based-input.js";
import type {
  SimWafRateBasedStatementInput,
  SimWafRateComponentInput,
  SimWafRateCustomKeyInput,
} from "../sim-waf-rate-based.type.js";
import {
  compileSimWafFieldToMatch,
  type SimWafFieldReader,
} from "../sim-waf-field-to-match.js";
import type { SimWafFieldToMatchInput } from "../sim-waf-field-to-match.type.js";
import { simWafCookies } from "../sim-waf-request-fields.js";
import {
  invalidSimWafRule,
  refuseSimWafRuleInput,
} from "../sim-waf-rule-refusals.js";
import type { SimWafStatementScope } from "../sim-waf-statement.js";
import { compileSimWafTextTransformations } from "../sim-waf-text-transformation.js";

/**
 * The value every malformed forwarded address is counted under, when the
 * fallback behaviour is to match.
 */
const malformedAddress = "malformed";

/** How many custom keys one rate limit can combine. */
const mostCustomKeys = 5;

/**
 * Count by the address a request came from.
 */
export function simWafSourceIpKey(
  request: SimWafInspectedRequest,
): readonly string[] {
  return [simWafCanonicalAddress(request.sourceIp)];
}

/**
 * Count by the address in a forwarding header.
 */
export function simWafForwardedIpKey(
  config: SimWafForwardedIpConfigInput | undefined,
  ruleName: string,
): SimWafRateAggregation {
  if (config === undefined) {
    invalidSimWafRule(
      ruleName,
      "A RateBasedStatement counting by a forwarded address needs a " +
        "ForwardedIPConfig",
    );
  }

  return addressKey(compileSimWafClientAddress(config, ruleName));
}

/**
 * Count by the parts of the request a rate limit lists.
 *
 * Each distinct combination of values is counted on its own. A part with
 * several values, such as a repeated query argument, puts the request in one
 * combination for each. A request missing any of the parts is neither counted
 * nor limited.
 */
export function compileSimWafRateCustomKeys(
  statement: SimWafRateBasedStatementInput,
  scope: SimWafStatementScope,
): SimWafRateAggregation {
  const keys = statement.CustomKeys ?? [];

  refuseKeyCombination(keys, scope.ruleName);

  const readers = keys.map((key) =>
    compileCustomKey(key, statement.ForwardedIPConfig, scope),
  );

  return (request): readonly string[] =>
    combinationsOf(readers.map((read) => read(request))).map((values) =>
      JSON.stringify(values),
    );
}

/**
 * Every way of taking one value from each key, which is none when a key has no
 * value.
 */
function combinationsOf(
  valuesByKey: readonly (readonly string[])[],
): readonly (readonly string[])[] {
  let combinations: readonly (readonly string[])[] = [[]];

  for (const values of valuesByKey) {
    combinations = combinations.flatMap((combination) =>
      values.map((value) => [...combination, value]),
    );
  }

  return combinations;
}

function refuseKeyCombination(
  keys: readonly SimWafRateCustomKeyInput[],
  ruleName: string,
): void {
  if (keys.length === 0 || keys.length > mostCustomKeys) {
    invalidSimWafRule(
      ruleName,
      `A RateBasedStatement aggregating on CUSTOM_KEYS lists one to ` +
        `${mostCustomKeys} CustomKeys, and this one lists ${keys.length}`,
    );
  }

  if (
    keys.every((key) => key.IP !== undefined || key.ForwardedIP !== undefined)
  ) {
    invalidSimWafRule(
      ruleName,
      "An IP or ForwardedIP custom key is combined with another kind of key. " +
        "A limit on the address alone aggregates on IP or FORWARDED_IP",
    );
  }
}

function compileCustomKey(
  key: SimWafRateCustomKeyInput,
  forwarded: SimWafForwardedIpConfigInput | undefined,
  scope: SimWafStatementScope,
): SimWafRateAggregation {
  const { ruleName } = scope;

  if (key.IP !== undefined) {
    return simWafSourceIpKey;
  }

  if (key.ForwardedIP !== undefined) {
    return simWafForwardedIpKey(forwarded, ruleName);
  }

  if (key.HTTPMethod !== undefined) {
    return (request): readonly string[] => [request.method];
  }

  if (key.ASN !== undefined) {
    const addressOf = addressKey(
      compileSimWafClientAddress(forwarded, ruleName),
    );

    return (request): readonly string[] =>
      addressOf(request).map((address) =>
        address === malformedAddress
          ? address
          : String(scope.clientOrigins.originOf(address).asn),
      );
  }

  if (key.LabelNamespace !== undefined) {
    return labelKey(key.LabelNamespace.Namespace, scope);
  }

  return compileComponentKey(key, ruleName);
}

/**
 * Count by a part of the request that can be transformed first.
 */
function compileComponentKey(
  key: SimWafRateCustomKeyInput,
  ruleName: string,
): SimWafRateAggregation {
  if (key.Cookie !== undefined) {
    const { Name: name } = key.Cookie;

    if (name === undefined || name === "") {
      invalidSimWafRule(ruleName, "A Cookie custom key needs a Name");
    }

    return componentKey(key.Cookie, ruleName, (request) =>
      simWafCookies(request.headers)
        .filter((cookie) => cookie.name === name)
        .map((cookie) => cookie.value),
    );
  }

  if (key.Header !== undefined) {
    return fieldKey(key.Header, { SingleHeader: key.Header }, ruleName);
  }

  if (key.QueryArgument !== undefined) {
    return fieldKey(
      key.QueryArgument,
      { SingleQueryArgument: key.QueryArgument },
      ruleName,
    );
  }

  if (key.QueryString !== undefined) {
    // A request with no query string has an empty one, which is no value to
    // count by.
    return componentKey(key.QueryString, ruleName, (request) =>
      request.queryString === "" ? [] : [request.queryString],
    );
  }

  if (key.UriPath !== undefined) {
    return fieldKey(key.UriPath, { UriPath: {} }, ruleName);
  }

  refuseSimWafRuleInput(
    ruleName,
    `the rate limit custom key ${Object.keys(key).join(", ")}`,
    "a request here has no TLS handshake to take a fingerprint from",
  );
}

function fieldKey(
  component: SimWafRateComponentInput,
  field: SimWafFieldToMatchInput,
  ruleName: string,
): SimWafRateAggregation {
  const read = compileSimWafFieldToMatch(field, ruleName);

  return componentKey(component, ruleName, (request) =>
    candidatesOf(read, request),
  );
}

function componentKey(
  component: SimWafRateComponentInput,
  ruleName: string,
  valuesOf: (request: SimWafInspectedRequest) => readonly string[],
): SimWafRateAggregation {
  const transform = compileSimWafTextTransformations(
    component.TextTransformations,
    ruleName,
  );

  return (request) =>
    distinct(valuesOf(request).map((value) => transform(value)));
}

function labelKey(
  namespace: string | undefined,
  scope: SimWafStatementScope,
): SimWafRateAggregation {
  if (namespace === undefined || namespace === "") {
    invalidSimWafRule(
      scope.ruleName,
      "A LabelNamespace custom key needs a Namespace",
    );
  }

  const qualified = namespace.startsWith("awswaf:")
    ? namespace
    : `${scope.labelNamespace}${namespace}`;

  return (request) => distinct(request.labels.within(qualified));
}

function addressKey(read: SimWafFieldReader): SimWafRateAggregation {
  return (request) => {
    const content = read(request);

    if (content.outcome === "inspect") {
      return content.candidates
        .slice(0, 1)
        .map((address) => simWafCanonicalAddress(address));
    }

    return content.outcome === "match" ? [malformedAddress] : [];
  };
}

function candidatesOf(
  read: SimWafFieldReader,
  request: SimWafInspectedRequest,
): readonly string[] {
  const content = read(request);

  return content.outcome === "inspect" ? content.candidates : [];
}

/**
 * The values of one key with repeats dropped, since a request counts once
 * towards each value however often it carries it.
 */
function distinct(values: readonly string[]): readonly string[] {
  return [...new Set(values)];
}
