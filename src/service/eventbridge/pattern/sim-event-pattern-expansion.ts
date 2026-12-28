import {
  SimEventPatternCombination,
  type SimEventPatternPath,
} from "./sim-event-pattern-combination.js";

/**
 * The one way to satisfy something with no conditions.
 */
function noPaths(): readonly (readonly SimEventPatternPath[])[] {
  return [[]];
}

/**
 * The ways to satisfy a pattern, or a part of one.
 *
 * Each way is the list of paths that have to match together. An `$or` adds a
 * way for each of its alternatives, and two parts that both have to match
 * multiply theirs. The ways are counted without being built, since a short
 * pattern can hold enough `$or` lists to make more than memory has room for.
 */
export class SimEventPatternExpansion {
  static readonly unconditional = new SimEventPatternExpansion(1, noPaths);

  readonly count: number;

  private readonly ways: () => readonly (readonly SimEventPatternPath[])[];

  private constructor(
    count: number,
    ways: () => readonly (readonly SimEventPatternPath[])[],
  ) {
    this.count = count;
    this.ways = ways;
  }

  /**
   * The one way to satisfy the conditions on a single path.
   */
  static ofPath(path: SimEventPatternPath): SimEventPatternExpansion {
    return new this(1, () => [[path]]);
  }

  /**
   * The ways to satisfy any one of several parts.
   */
  static anyOf(
    parts: readonly SimEventPatternExpansion[],
  ): SimEventPatternExpansion {
    return new this(
      parts.reduce((count, part) => count + part.count, 0),
      () => parts.flatMap((part) => part.ways()),
    );
  }

  /**
   * The ways to satisfy both this part and another.
   */
  and(other: SimEventPatternExpansion): SimEventPatternExpansion {
    return new SimEventPatternExpansion(this.count * other.count, () => {
      const otherWays = other.ways();

      return this.ways().flatMap((way) =>
        otherWays.map((otherWay) => [...way, ...otherWay]),
      );
    });
  }

  /**
   * Build every way as something an event can be matched against.
   */
  combinations(): readonly SimEventPatternCombination[] {
    return this.ways().map((paths) => new SimEventPatternCombination(paths));
  }
}
