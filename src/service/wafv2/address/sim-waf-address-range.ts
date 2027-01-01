import { BlockList, isIP } from "node:net";

import { SimWafDeclarationError } from "../error/sim-wafv2.error.js";

/**
 * One address or range of addresses, and what a test declared about the
 * requests from inside it.
 */
export class SimWafDeclaredAddressRange<T> {
  public readonly declared: T;

  /**
   * How narrow the range is, as the length of its prefix. A single address is
   * the narrowest range of its family.
   */
  public readonly prefixLength: number;

  readonly #addresses = new BlockList();

  private constructor(range: CheckedRange, declared: T) {
    this.declared = declared;
    this.prefixLength = range.prefix ?? widestPrefix(range.family);

    if (range.prefix === undefined) {
      this.#addresses.addAddress(range.address, range.family);
    } else {
      this.#addresses.addSubnet(range.address, range.prefix, range.family);
    }
  }

  /**
   * Read one range a test declared, refusing what is not an address or a CIDR
   * range.
   */
  static read<T>(range: string, declared: T): SimWafDeclaredAddressRange<T> {
    return new SimWafDeclaredAddressRange(checkedRange(range), declared);
  }

  /**
   * Whether one client address falls inside this range.
   *
   * An IPv4 address is never inside an IPv6 range, nor the reverse, which is
   * how an AWS IP set holding one kind treats the other.
   */
  holds(sourceIp: string): boolean {
    const family = familyOf(sourceIp);

    return family !== undefined && this.#addresses.check(sourceIp, family);
  }
}

type AddressFamily = "ipv4" | "ipv6";

interface CheckedRange {
  readonly address: string;
  readonly prefix: number | undefined;
  readonly family: AddressFamily;
}

/**
 * Read an address or a CIDR range into the address, the prefix length and the
 * family.
 */
function checkedRange(range: string): CheckedRange {
  const [address = "", prefixText, ...rest] = range.trim().split("/");
  const family = familyOf(address);

  if (family === undefined || rest.length > 0) {
    throw invalidRange(range);
  }

  if (prefixText === undefined) {
    return { address, prefix: undefined, family };
  }

  const prefix = Number(prefixText);

  if (!/^\d+$/u.test(prefixText) || prefix > widestPrefix(family)) {
    throw invalidRange(range);
  }

  return { address, prefix, family };
}

function widestPrefix(family: AddressFamily): number {
  return family === "ipv4" ? 32 : 128;
}

function familyOf(address: string): AddressFamily | undefined {
  switch (isIP(address)) {
    case 4: {
      return "ipv4";
    }
    case 6: {
      return "ipv6";
    }
    default: {
      return undefined;
    }
  }
}

function invalidRange(range: string): SimWafDeclarationError {
  return new SimWafDeclarationError(
    `A declaration by address needs one IPv4 or IPv6 address, or a CIDR ` +
      `range such as 185.220.101.0/24, and ${range} is neither`,
  );
}
