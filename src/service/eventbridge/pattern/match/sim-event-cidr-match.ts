import { BlockList, isIP } from "node:net";

import type { JSONValue } from "../../../../util/type-guard/json.js";
import {
  eventPatternRefusal,
  patternString,
} from "../sim-event-pattern-refusals.js";
import { SimEventPatternMatch } from "./sim-event-pattern-match.js";

/**
 * The operator name real EventBridge gives this match.
 */
export const eventPatternCidrOperator = "cidr";

/**
 * An address, a slash and a prefix length.
 */
const cidrNotation = /^(?<address>[^/]+)\/(?<prefix>\d{1,3})$/u;

type AddressFamily = "ipv4" | "ipv6";

/**
 * The family of one address, if it is an address.
 */
function familyOf(address: string): AddressFamily | undefined {
  const version = isIP(address);

  if (version === 0) {
    return undefined;
  }

  return version === 4 ? "ipv4" : "ipv6";
}

/**
 * `{"cidr": "10.0.0.0/24"}`, for an IPv4 or an IPv6 range.
 *
 * An event value that is not an IP address matches no range, and an address of
 * one family never falls inside a range of the other.
 */
export class SimEventCidrMatch extends SimEventPatternMatch {
  private readonly addresses: BlockList;
  private readonly family: AddressFamily;

  private constructor(address: string, prefix: number, family: AddressFamily) {
    super();
    this.family = family;
    this.addresses = new BlockList();
    this.addresses.addSubnet(address, prefix, family);
  }

  /**
   * Read a `cidr` condition.
   */
  static of(operand: JSONValue): SimEventCidrMatch {
    const range = patternString(operand, eventPatternCidrOperator);
    const { address = "", prefix } = cidrNotation.exec(range)?.groups ?? {};
    const family = familyOf(address);
    const length = Number(prefix);

    if (family === undefined || length > (family === "ipv4" ? 32 : 128)) {
      throw eventPatternRefusal(
        `${eventPatternCidrOperator} match takes an IPv4 or IPv6 range such ` +
          `as 10.0.0.0/24, and this one takes ${JSON.stringify(range)}`,
      );
    }

    return new this(address, length, family);
  }

  /**
   * Whether a value the event carries is an address inside the range.
   */
  matchesValue(value: unknown): boolean {
    return (
      typeof value === "string" &&
      familyOf(value) === this.family &&
      this.addresses.check(value, this.family)
    );
  }
}
