import type { SimElbV2MatchableRequest } from "./sim-elbv2-matchable-request.js";

/**
 * Decides whether one condition on a rule claims a request.
 *
 * There is one implementation per condition field, and a rule holds its
 * conditions as these once it exists.
 */
export interface SimElbV2ConditionMatcher {
  /** How many values this condition compares a request against. */
  readonly evaluations: number;
  /** How many wildcard characters those values hold between them. */
  readonly wildcards: number;

  /**
   * Whether this condition is satisfied by a request.
   */
  matches(request: SimElbV2MatchableRequest): boolean;
}

/**
 * One value a condition compares part of a request against, compiled.
 */
export interface SimElbV2ConditionPattern {
  /** How many wildcard characters the value holds. */
  readonly wildcards: number;

  /**
   * Whether part of a request is something this value matches.
   */
  matches(value: string): boolean;
}

/**
 * A condition matching one part of a request against a list of patterns.
 *
 * A condition with several values is satisfied when any one of them matches,
 * which is what makes a value list an or and several conditions on a rule an
 * and. Each subclass says which part of the request its field compares.
 */
export abstract class SimElbV2PatternListMatcher implements SimElbV2ConditionMatcher {
  public readonly evaluations: number;
  public readonly wildcards: number;

  protected constructor(
    private readonly patterns: readonly SimElbV2ConditionPattern[],
  ) {
    this.evaluations = patterns.length;
    this.wildcards = patterns.reduce(
      (total, pattern) => total + pattern.wildcards,
      0,
    );
  }

  matches(request: SimElbV2MatchableRequest): boolean {
    const subject = this.subject(request);

    return (
      subject !== undefined &&
      this.patterns.some((pattern) => pattern.matches(subject))
    );
  }

  /**
   * The part of the request this field compares its values against, or nothing
   * when the request does not carry it.
   */
  protected abstract subject(
    request: SimElbV2MatchableRequest,
  ): string | undefined;
}
