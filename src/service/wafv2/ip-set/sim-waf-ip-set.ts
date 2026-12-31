import { BlockList, isIPv4, isIPv6 } from "node:net";

import { SimWafInvalidParameterException } from "../error/sim-wafv2.error.js";
import {
  SimWafResource,
  type SimWafResourceProperties,
} from "../resource/sim-waf-resource.js";

/**
 * Which kind of address an IP set holds. A set holds one or the other, never
 * both, as it does on AWS.
 */
export type SimWafIpAddressVersion = "IPV4" | "IPV6";

interface SimWafIpSetProperties extends SimWafResourceProperties {
  readonly ipAddressVersion: SimWafIpAddressVersion;
  readonly addresses: readonly string[];
}

/**
 * One named list of address ranges.
 *
 * An `IPSetReferenceStatement` asks the set whether it holds an address when a
 * request arrives. A rule follows its set through every update.
 */
export class SimWafIpSet extends SimWafResource {
  public readonly ipAddressVersion: SimWafIpAddressVersion;

  #addresses: readonly string[];
  #ranges: BlockList;

  constructor(properties: SimWafIpSetProperties) {
    super("ipset", properties);

    this.ipAddressVersion = properties.ipAddressVersion;
    this.#addresses = checkedAddresses(
      properties.addresses,
      properties.ipAddressVersion,
    );
    this.#ranges = rangesOf(this.#addresses, this.ipAddressVersion);
  }

  /**
   * The ranges this set holds.
   */
  get addresses(): readonly string[] {
    return this.#addresses;
  }

  /**
   * Whether one client address is inside any range of this set.
   *
   * An address of the other version never is.
   */
  holds(address: string): boolean {
    return (
      isVersion(address, this.ipAddressVersion) &&
      this.#ranges.check(address, familyOf(this.ipAddressVersion))
    );
  }

  /**
   * Write a new list of ranges over this one.
   *
   * The addresses are checked before anything is replaced. A set that refuses
   * an update keeps the ranges it had.
   */
  replaceAddresses(properties: {
    readonly addresses: readonly string[];
    readonly description?: string | undefined;
    readonly lockToken: string | undefined;
  }): void {
    const addresses = checkedAddresses(
      properties.addresses,
      this.ipAddressVersion,
    );

    this.takeLock(properties.lockToken);
    this.replaceDescription(properties.description);
    this.#addresses = addresses;
    this.#ranges = rangesOf(addresses, this.ipAddressVersion);
  }
}

function rangesOf(
  addresses: readonly string[],
  version: SimWafIpAddressVersion,
): BlockList {
  const ranges = new BlockList();

  for (const range of addresses) {
    const [address = "", prefix] = range.split("/", 2);

    ranges.addSubnet(address, Number(prefix), familyOf(version));
  }

  return ranges;
}

function familyOf(version: SimWafIpAddressVersion): "ipv4" | "ipv6" {
  return version === "IPV4" ? "ipv4" : "ipv6";
}

function isVersion(address: string, version: SimWafIpAddressVersion): boolean {
  return version === "IPV4" ? isIPv4(address) : isIPv6(address);
}

function checkedAddresses(
  addresses: readonly string[],
  version: SimWafIpAddressVersion,
): readonly string[] {
  return addresses.map((address) => checkedAddress(address, version));
}

/**
 * Read the address version a request named, refusing anything else.
 */
export function requiredSimWafIpAddressVersion(
  version: string | undefined,
): SimWafIpAddressVersion {
  if (version !== "IPV4" && version !== "IPV6") {
    throw new SimWafInvalidParameterException(
      `Error reason: The IP address version is not valid, field: ` +
        `IP_ADDRESS_VERSION, parameter: ${String(version)}`,
    );
  }

  return version;
}

/**
 * A prefix length as WAF writes one, which is digits and nothing else.
 *
 * Reading it as a number alone would take `192.0.2.0/` as `/0`, and would take
 * a signed, spaced or hexadecimal prefix as well.
 */
const decimalPrefix = /^\d+$/u;

/**
 * Check one address is written the way WAF wants it.
 *
 * WAF takes CIDR notation and nothing else, so a bare address is refused here
 * as it is on AWS: `192.0.2.44` has to be written `192.0.2.44/32`, and that is
 * a mistake worth meeting in a test rather than in a deployment. A range of
 * every address is refused too. WAF takes every CIDR range except `/0`.
 */
function checkedAddress(
  address: string,
  version: SimWafIpAddressVersion,
): string {
  const longestPrefix = version === "IPV4" ? 32 : 128;
  const separator = address.lastIndexOf("/");
  const prefix = address.slice(separator + 1);

  if (
    separator === -1 ||
    !isVersion(address.slice(0, separator), version) ||
    !decimalPrefix.test(prefix) ||
    Number(prefix) === 0 ||
    Number(prefix) > longestPrefix
  ) {
    throw new SimWafInvalidParameterException(
      `Error reason: The IP address ${address} is not valid ${version} CIDR ` +
        `notation, field: IP_ADDRESS, parameter: ${address}`,
    );
  }

  return address;
}
