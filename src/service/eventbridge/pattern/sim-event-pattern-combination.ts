import type { SimEventFields } from "./sim-event-fields.js";
import { SimEventListMembership } from "./sim-event-list-membership.js";
import type { SimEventPatternField } from "./sim-event-pattern-field.js";

/**
 * The conditions a pattern puts on the field at one path.
 */
export interface SimEventPatternPath {
  readonly path: string;
  readonly field: SimEventPatternField;
}

/**
 * Order paths by UTF-16 code unit, as `aws/event-ruler` sorts them.
 */
function comparePaths(
  { path: left }: SimEventPatternPath,
  { path: right }: SimEventPatternPath,
): number {
  if (left === right) {
    return 0;
  }

  return left < right ? -1 : 1;
}

/**
 * One way to satisfy a pattern, with an alternative picked from every `$or`.
 *
 * Every path has to match, and values read from the same list have to come
 * from the same member of it. This follows `aws/event-ruler`, the matcher AWS
 * publishes.
 *
 * The order of the paths shows in the answer. `{"exists": false}` is asked of
 * the list members the earlier paths matched in, or of the whole list when no
 * earlier path has picked one.
 */
export class SimEventPatternCombination {
  private readonly paths: readonly SimEventPatternPath[];

  constructor(paths: readonly SimEventPatternPath[]) {
    this.paths = paths.toSorted(comparePaths);
  }

  /**
   * Whether an event's fields satisfy every path.
   */
  matches(fields: SimEventFields): boolean {
    return this.matchesFrom(0, fields, SimEventListMembership.none);
  }

  /**
   * Whether the paths from one position on hold, given the list members the
   * paths before it matched in.
   */
  private matchesFrom(
    position: number,
    fields: SimEventFields,
    membership: SimEventListMembership,
  ): boolean {
    const next = this.paths.at(position);

    if (next === undefined) {
      return true;
    }

    const carried = fields.at(next.path, membership);

    if (carried.length === 0) {
      return (
        next.field.matchesAbsent() &&
        this.matchesFrom(position + 1, fields, membership)
      );
    }

    // Values from the same members lead to the same answer for later paths,
    // so each membership is followed once.
    const memberships = new Set(
      carried
        .filter(({ value }) => next.field.matches(value))
        .map((matched) => matched.membership),
    );

    return memberships
      .values()
      .some((matched) =>
        this.matchesFrom(position + 1, fields, membership.and(matched)),
      );
  }
}
