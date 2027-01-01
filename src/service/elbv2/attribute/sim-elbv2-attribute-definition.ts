/**
 * One attribute of a load balancer or a target group: its key, the value it has
 * until a request changes it, and the values it takes.
 *
 * Every ELB attribute value is a string, whatever it holds. A flag is `"true"`
 * and a duration is `"300"`, in requests and in describes alike.
 */
export interface SimElbV2AttributeDefinition {
  readonly key: string;
  readonly initial: string;
  /** The values it takes, as a refusal names them. */
  readonly expected: string;
  readonly accepts: (value: string) => boolean;
}

/**
 * A rule between two attributes: one of them can only be set while the other
 * has one of these values.
 */
export interface SimElbV2AttributeRequirement {
  readonly key: string;
  /** The value that leaves the attribute off, and the other one free. */
  readonly off: string;
  readonly requires: string;
  readonly values: readonly string[];
}

/**
 * An attribute that is one of a list of values.
 */
export function simElbV2ChoiceAttribute(
  key: string,
  values: readonly [string, ...string[]],
): SimElbV2AttributeDefinition {
  return {
    key,
    initial: values[0],
    expected: values.join(", "),
    accepts: (value) => values.includes(value),
  };
}

/**
 * An attribute that is on or off, and off until a request turns it on.
 */
export function simElbV2FlagAttribute(
  key: string,
): SimElbV2AttributeDefinition {
  return simElbV2ChoiceAttribute(key, ["false", "true"]);
}

interface SimElbV2RangeAttributeProperties {
  readonly initial: string;
  readonly minimum: number;
  readonly maximum: number;
  /** A word or number outside the range that is also taken, such as `off`. */
  readonly or?: string;
}

/**
 * An attribute that is a whole number within a range.
 */
export function simElbV2RangeAttribute(
  key: string,
  properties: SimElbV2RangeAttributeProperties,
): SimElbV2AttributeDefinition {
  const { initial, minimum, maximum, or } = properties;
  const range = `a whole number from ${String(minimum)} to ${String(maximum)}`;

  return {
    key,
    initial,
    expected: or === undefined ? range : `${or}, or ${range}`,
    accepts: (value) =>
      value === or ||
      (/^\d+$/u.test(value) &&
        Number(value) >= minimum &&
        Number(value) <= maximum),
  };
}
