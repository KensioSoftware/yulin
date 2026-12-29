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
 * The list members a path can match in, given the ones earlier paths did.
 */
function membershipsAt(
  { path, field }: SimEventPatternPath,
  fields: SimEventFields,
  membership: SimEventListMembership,
): readonly SimEventListMembership[] {
  const carried = fields.at(path, membership);

  if (carried.length === 0) {
    return field.matchesAbsent() ? [membership] : [];
  }

  return carried
    .filter(({ value }) => field.matches(value))
    .map((matched) => membership.and(matched.membership));
}

/**
 * Keep one of each group of memberships naming the same list members.
 */
function distinctMemberships(
  memberships: readonly SimEventListMembership[],
): SimEventListMembership[] {
  return new Map(memberships.map((membership) => [membership.key, membership]))
    .values()
    .toArray();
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
   * The paths of the fields this puts conditions on.
   */
  get fieldPaths(): readonly string[] {
    return this.paths.map(({ path }) => path);
  }

  /**
   * Whether an event's fields satisfy every path.
   *
   * The walk keeps every choice of list members that satisfies the paths so
   * far. A list no later path reads from is dropped from the choices, and the
   * ones left equal are merged. Lists that are separate from each other then
   * add to the work of a match without multiplying it.
   */
  matches(fields: SimEventFields): boolean {
    let memberships = [SimEventListMembership.none];

    for (const [position, path] of this.paths.entries()) {
      const laterLists = this.listsAfter(position, fields);

      memberships = distinctMemberships(
        memberships
          .flatMap((membership) => membershipsAt(path, fields, membership))
          .map((membership) => membership.within(laterLists)),
      );
    }

    return memberships.length > 0;
  }

  /**
   * The lists that the paths after a position read from.
   */
  private listsAfter(
    position: number,
    fields: SimEventFields,
  ): ReadonlySet<number> {
    return new Set(
      this.paths
        .slice(position + 1)
        .flatMap(({ path }) => [...fields.listsAt(path)]),
    );
  }
}
