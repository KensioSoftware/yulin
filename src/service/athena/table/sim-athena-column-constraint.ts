/** What a query's filters leave of one partition column. */
export interface SimAthenaColumnConstraint {
  /** The values the filters name, or nothing where they give only a range. */
  readonly values: readonly string[] | undefined;

  /** Whether the filters let this value through. */
  readonly allows: (value: string) => boolean;
}

/** A constraint letting through the values a query names. */
export function simAthenaNamedValues(
  values: readonly string[],
): SimAthenaColumnConstraint {
  const named = new Set(values);

  return { values, allows: (value) => named.has(value) };
}

/** A constraint letting through what both of these do. */
export function simAthenaBothConstraints(
  first: SimAthenaColumnConstraint,
  second: SimAthenaColumnConstraint,
): SimAthenaColumnConstraint {
  const allows = (value: string): boolean =>
    first.allows(value) && second.allows(value);

  return { values: (first.values ?? second.values)?.filter(allows), allows };
}

/**
 * A constraint letting through what any of these does.
 *
 * It names its values only where every one of them does. A range beside a list
 * of values lets through values the list never names.
 */
export function simAthenaAnyConstraint(
  constraints: readonly SimAthenaColumnConstraint[],
): SimAthenaColumnConstraint {
  const named = constraints.map((constraint) => constraint.values);

  return {
    values: named.every((values) => values !== undefined)
      ? [...new Set(named.flat())]
      : undefined,
    allows: (value) =>
      constraints.some((constraint) => constraint.allows(value)),
  };
}
