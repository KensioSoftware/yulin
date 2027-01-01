import { SimElbV2ValidationError } from "../error/sim-elbv2.error.js";

const simulatedIpAddressTypes: ReadonlySet<string> = new Set([
  "ipv4",
  "dualstack",
]);

/**
 * Read the type of address a load balancer answers on, which is `ipv4` where a
 * request names none.
 */
export function simElbV2IpAddressType(value: string | undefined): string {
  if (value === undefined) {
    return "ipv4";
  }

  if (!simulatedIpAddressTypes.has(value)) {
    throw new SimElbV2ValidationError(
      `IpAddressType '${value}' is not valid. An address type is ` +
        `${[...simulatedIpAddressTypes].join(" or ")}.`,
    );
  }

  return value;
}
