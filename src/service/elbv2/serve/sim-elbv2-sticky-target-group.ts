import type { SimClock } from "../../../util/clock/sim-clock.js";
import { isRecord } from "../../../util/type-guard/record.js";
import type { SimElbV2Forward } from "../action/sim-elbv2-forward.js";

/**
 * The cookie naming the target group a client was sent to, and the copy of it
 * for cross-origin requests.
 */
const cookieName = "AWSALBTG";
const crossOriginCookieName = "AWSALBTGCORS";

/**
 * The cookies a request carries, by name.
 */
function requestCookies(request: Request): ReadonlyMap<string, string> {
  const pairs = (request.headers.get("cookie") ?? "").split(";");

  return new Map(
    pairs.map((pair) => {
      const separator = pair.indexOf("=");

      return [pair.slice(0, separator).trim(), pair.slice(separator + 1)];
    }),
  );
}

/**
 * Read what a cookie value says, or nothing where this did not write it.
 */
function decode(value: string): unknown {
  try {
    return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
}

/**
 * Keeps a client on the target group it was first sent to.
 *
 * Real ELB encrypts the cookie. Here it holds the target group and when the
 * client stops being kept on it, encoded so it reads as an opaque value.
 */
export class SimElbV2StickyTargetGroup {
  constructor(private readonly clock: SimClock) {}

  /**
   * The target group a request's cookie names, where the client is still kept
   * on it.
   *
   * A cookie naming a group the action no longer forwards to is ignored, and
   * the request is treated as one from a new client.
   */
  read(request: Request, forward: SimElbV2Forward): string | undefined {
    if (forward.stickySeconds === undefined) {
      return undefined;
    }

    const cookies = requestCookies(request);
    const value =
      cookies.get(cookieName) ?? cookies.get(crossOriginCookieName) ?? "";
    const held = decode(value);

    if (
      !isRecord(held) ||
      typeof held["group"] !== "string" ||
      typeof held["until"] !== "number"
    ) {
      return undefined;
    }

    const { group, until } = held;
    const kept = until > this.clock.now().getTime() && forward.includes(group);

    return kept ? group : undefined;
  }

  /**
   * The `Set-Cookie` headers keeping a client on a target group, which are none
   * where the action has no stickiness.
   */
  cookies(arn: string, forward: SimElbV2Forward): readonly string[] {
    if (forward.stickySeconds === undefined) {
      return [];
    }

    const until = new Date(
      this.clock.now().getTime() + forward.stickySeconds * 1000,
    );
    const value = Buffer.from(
      JSON.stringify({ group: arn, until: until.getTime() }),
    ).toString("base64url");
    const attributes = `${value}; Expires=${until.toUTCString()}; Path=/`;

    return [
      `${cookieName}=${attributes}`,
      `${crossOriginCookieName}=${attributes}; SameSite=None; Secure`,
    ];
  }
}
