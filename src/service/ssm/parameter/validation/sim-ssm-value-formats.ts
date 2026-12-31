import { isIPv4, isIPv6 } from "node:net";

// The repetition is bounded.
// oxlint-disable-next-line security/detect-unsafe-regex
const hostLabel = /^[a-z\d](?:[a-z\d\-]{0,61}[a-z\d])?$/iv;
const emailLocalPart =
  // Each repeated group starts with a dot, which its body cannot match.
  // oxlint-disable-next-line security/detect-unsafe-regex
  /^[\w!#$%\u{26}'*+\/=?^`\{\|\}~\-]+(?:\.[\w!#$%\u{26}'*+\/=?^`\{\|\}~\-]+)*$/v;
const integerPattern = /^(?:0|-?[1-9]\d*)$/v;
// Each optional group starts with a character no digit run matches.
// oxlint-disable-next-line security/detect-unsafe-regex
const floatPattern = /^-?\d+(?:\.\d+)?(?:e[+\-]?\d+)?$/iv;

/**
 * A signed 32-bit integer, with no leading zeros, plus sign or decimal point.
 */
export function isSimSsmInteger(value: string): boolean {
  const number = Number(value);

  return (
    integerPattern.test(value) &&
    number >= -2_147_483_648 &&
    number <= 2_147_483_647
  );
}

/**
 * A number a 64-bit float holds, refusing one that overflows or rounds away
 * to zero.
 */
export function isSimSsmFloat(value: string): boolean {
  const number = Number(value);

  if (!floatPattern.test(value) || !Number.isFinite(number)) {
    return false;
  }

  const [digits = ""] = value.toLowerCase().split("e", 1);

  return number !== 0 || !/[1-9]/v.test(digits);
}

/**
 * A host name of one label or more. An IP address is not one.
 */
export function isSimSsmHostname(value: string): boolean {
  return (
    value.length <= 253 &&
    !isIPv4(value) &&
    value.split(".").every((label) => hostLabel.test(label))
  );
}

/**
 * A bare email address, whose domain has at least two labels.
 */
export function isSimSsmEmail(value: string): boolean {
  const at = value.lastIndexOf("@");
  const domain = value.slice(at + 1);

  return (
    emailLocalPart.test(value.slice(0, Math.max(at, 0))) &&
    domain.includes(".") &&
    isSimSsmHostname(domain)
  );
}

/**
 * An IPv6 address with no zone ID.
 */
export function isSimSsmIpv6Address(value: string): boolean {
  return isIPv6(value) && !value.includes("%");
}

/**
 * A URL with a scheme and a host, carrying no password.
 */
export function isSimSsmUrl(value: string): boolean {
  if (!/^[a-z][a-z\d+.\-]*:\/\/[^\/]/iv.test(value) || /\s/v.test(value)) {
    return false;
  }

  const url = URL.parse(value);

  return url !== null && url.hostname !== "" && url.password === "";
}
