import type {
  SimElbV2ActionInput,
  SimElbV2TargetGroupStickinessConfig,
  SimElbV2TargetGroupTuple,
} from "../command/sim-elbv2-shared.command.js";
import { SimElbV2ValidationError } from "../error/sim-elbv2.error.js";

/**
 * How many target groups real ELB takes on one forward action.
 */
const maximumTargetGroups = 5;

/**
 * The largest weight real ELB takes.
 */
const maximumWeight = 999;

/**
 * The longest a client can be kept on one target group, which is seven days.
 */
const maximumStickySeconds = 604_800;

/**
 * One target group a forward action sends requests to, and its share of them.
 */
export interface SimElbV2WeightedTargetGroup {
  readonly arn: string;
  readonly weight: number;
}

/**
 * Whether a value is a whole number between two bounds.
 */
function isWholeNumber(
  value: number | undefined,
  minimum: number,
  maximum: number,
): value is number {
  return (
    value !== undefined &&
    Number.isSafeInteger(value) &&
    value >= minimum &&
    value <= maximum
  );
}

/**
 * Read one entry of a `ForwardConfig`.
 *
 * A weight can be left out only where there is nothing to share requests with.
 */
function readTargetGroup(
  tuple: SimElbV2TargetGroupTuple,
  alone: boolean,
  field: string,
): SimElbV2WeightedTargetGroup {
  if (tuple.TargetGroupArn === undefined) {
    throw new SimElbV2ValidationError(
      `${field} forward action ForwardConfig has a target group with no ` +
        `TargetGroupArn`,
    );
  }

  const weight = tuple.Weight ?? (alone ? 1 : undefined);

  if (!isWholeNumber(weight, 0, maximumWeight)) {
    throw new SimElbV2ValidationError(
      `${field} forward action to several target groups requires a Weight ` +
        `from 0 to ${String(maximumWeight)} on each of them`,
    );
  }

  return { arn: tuple.TargetGroupArn, weight };
}

/**
 * Read the target groups a forward action names, whichever form it names them
 * in.
 *
 * An action can use both forms at once, which is what `DescribeListeners`
 * reports, as long as they name the same single target group.
 */
function readTargetGroups(
  input: SimElbV2ActionInput,
  field: string,
): readonly SimElbV2WeightedTargetGroup[] {
  const tuples = input.ForwardConfig?.TargetGroups ?? [];
  const groups = tuples.map((tuple) =>
    readTargetGroup(tuple, tuples.length === 1, field),
  );

  if (groups.length > maximumTargetGroups) {
    throw new SimElbV2ValidationError(
      `${field} forward action names ${String(groups.length)} target groups, ` +
        `and ELB takes at most ${String(maximumTargetGroups)}`,
    );
  }

  if (input.TargetGroupArn === undefined) {
    return groups;
  }

  if (groups.length === 0) {
    return [{ arn: input.TargetGroupArn, weight: 1 }];
  }

  if (groups.length > 1 || groups[0]?.arn !== input.TargetGroupArn) {
    throw new SimElbV2ValidationError(
      `${field} forward action has both a TargetGroupArn and a ForwardConfig, ` +
        `which must then name that one target group`,
    );
  }

  return groups;
}

/**
 * Read how long a client is kept on the target group it was first sent to, or
 * nothing where it is not kept.
 */
function readStickySeconds(
  config: SimElbV2TargetGroupStickinessConfig | undefined,
  field: string,
): number | undefined {
  if (config?.Enabled !== true) {
    return undefined;
  }

  const seconds = config.DurationSeconds;

  if (!isWholeNumber(seconds, 1, maximumStickySeconds)) {
    throw new SimElbV2ValidationError(
      `${field} forward action with target group stickiness enabled requires ` +
        `a DurationSeconds from 1 to ${String(maximumStickySeconds)}`,
    );
  }

  return seconds;
}

/**
 * Where a forward action sends requests, checked as real ELB checks it.
 */
export class SimElbV2Forward {
  public readonly targetGroups: readonly SimElbV2WeightedTargetGroup[];
  /** How long a client stays on one target group, where it is kept on one. */
  public readonly stickySeconds: number | undefined;

  constructor(input: SimElbV2ActionInput, field: string) {
    this.targetGroups = readTargetGroups(input, field);
    this.stickySeconds = readStickySeconds(
      input.ForwardConfig?.TargetGroupStickinessConfig,
      field,
    );

    if (this.targetGroups.length === 0) {
      throw new SimElbV2ValidationError(
        `${field} forward action requires a TargetGroupArn or a ` +
          `ForwardConfig naming at least one target group`,
      );
    }
  }

  /**
   * The target group one request goes to, given a draw from 0 up to 1.
   *
   * Each request is decided on its own, so a weight is a probability. There is
   * nowhere to send a request when every weight is zero.
   */
  choose(draw: number): string | undefined {
    const total = this.targetGroups.reduce(
      (sum, group) => sum + group.weight,
      0,
    );
    let remaining = draw * total;

    return this.targetGroups.find((group) => {
      remaining -= group.weight;

      return remaining < 0;
    })?.arn;
  }

  /**
   * Whether this action forwards to a target group.
   */
  includes(arn: string): boolean {
    return this.targetGroups.some((group) => group.arn === arn);
  }
}
