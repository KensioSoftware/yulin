import { isIPv6, SocketAddress } from "node:net";

/**
 * One way of writing an address. IPv6 has several, and a client counted under
 * each of them would have a limit for each.
 */
export function simWafCanonicalAddress(address: string): string {
  return isIPv6(address)
    ? new SocketAddress({ address, family: "ipv6" }).address
    : address;
}
