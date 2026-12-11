import { SimCognitoInvalidParameterException } from "../../error/sim-cognito.error.js";
import type { SimCognitoUser } from "../../user-pool/user/sim-cognito-user.js";
import {
  simCognitoCaseInsensitiveSearch,
  simCognitoSearchable,
  type SimCognitoFilterValue,
} from "./sim-cognito-searchable-attributes.js";

/**
 * The longest filter string `ListUsers` takes.
 */
const maxFilterLength = 256;

/**
 * One filter in the documented form: an attribute name, which may be quoted,
 * then `=` or `^=`, then a value in double quotes with `\"` and `\\` escaped.
 */
const filterPattern =
  /^\s*(?:"(?<quotedName>[^"]+)"|(?<name>[^\s"=^]+))\s*(?<operator>\^=|=)\s*"(?<value>(?:[^"\\]|\\.)*)"\s*$/u;

interface SimCognitoUserFilterProperties {
  readonly attribute: string;
  readonly read: SimCognitoFilterValue;
  readonly prefix: boolean;
  readonly value: string;
}

/**
 * A `ListUsers` filter, read from its string form.
 *
 * Cognito documents one attribute per filter, compared exactly with `=` or by
 * prefix with `^=`, and only on the standard attributes it indexes. Anything
 * else is refused by name rather than ignored: a filter that matched nothing,
 * or everything, would answer with the wrong users, and a test would pass
 * against a listing AWS refuses to produce.
 *
 * Values compare case sensitively, except `cognito:user_status`. AWS calls out
 * `username` and `status` as case sensitive and `cognito:user_status` as not,
 * and says nothing of the others, so they follow the stricter rule.
 *
 * https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_ListUsers.html
 */
export class SimCognitoUserFilter {
  private readonly attribute: string;
  private readonly read: SimCognitoFilterValue;
  private readonly prefix: boolean;
  private readonly value: string;

  private constructor(properties: SimCognitoUserFilterProperties) {
    this.attribute = properties.attribute;
    this.read = properties.read;
    this.prefix = properties.prefix;
    this.value = properties.value;
  }

  /**
   * Read a filter string, or answer undefined for none.
   *
   * An empty filter lists every user, as AWS documents.
   */
  static parse(filter: string | undefined): SimCognitoUserFilter | undefined {
    if (filter === undefined || filter.trim() === "") {
      return undefined;
    }

    if (filter.length > maxFilterLength) {
      throw new SimCognitoInvalidParameterException(
        `ListUsers Filter must be at most ${String(maxFilterLength)} characters.`,
      );
    }

    const groups = filterPattern.exec(filter)?.groups;

    if (groups === undefined) {
      throw new SimCognitoInvalidParameterException(
        `ListUsers Filter '${filter}' is not of the form ` +
          `attribute = "value" or attribute ^= "value". Cognito takes one ` +
          `attribute per filter, with = for an exact match and ^= for a prefix.`,
      );
    }

    const attribute = groups["quotedName"] ?? groups["name"] ?? "";

    return new SimCognitoUserFilter({
      attribute,
      read: this.requireSearchable(attribute),
      prefix: groups["operator"] === "^=",
      value: (groups["value"] ?? "").replaceAll(/\\(.)/gu, "$1"),
    });
  }

  private static requireSearchable(attribute: string): SimCognitoFilterValue {
    const read = simCognitoSearchable.get(attribute);

    if (read !== undefined) {
      return read;
    }

    throw new SimCognitoInvalidParameterException(
      `ListUsers Filter cannot search ${attribute}. Cognito searches only ` +
        `${simCognitoSearchable.keys().toArray().join(", ")}, and no custom attribute.`,
    );
  }

  /**
   * Whether a user matches this filter. A user without the attribute matches
   * nothing.
   */
  matches(user: SimCognitoUser): boolean {
    const held = this.read(user);

    if (held === undefined) {
      return false;
    }

    const [candidate, wanted] = this.comparable(held);

    if (this.prefix) {
      return candidate.startsWith(wanted);
    }

    return candidate === wanted;
  }

  private comparable(held: string): readonly [string, string] {
    if (simCognitoCaseInsensitiveSearch.has(this.attribute)) {
      return [held.toLowerCase(), this.value.toLowerCase()];
    }

    return [held, this.value];
  }
}
