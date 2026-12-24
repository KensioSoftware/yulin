import { assertDefined } from "../../../util/type-guard/defined.js";
import { SimCronField } from "../../../util/schedule/cron/sim-cron-field.js";
import { awsCronFieldSpecs } from "../../../util/schedule/cron/sim-cron-field-spec.js";
import { SimSchedule } from "../../../util/schedule/sim-schedule.js";
import type { SimScheduleDialect } from "../../../util/schedule/sim-schedule-dialect.js";
import {
  SimScheduleExpressionError,
  SimUnsimulatedScheduleExpressionError,
} from "../../../util/schedule/sim-schedule.error.js";
import {
  SimSecretsManagerInvalidParameterException,
  SimSecretsManagerUnsimulatedScheduleException,
} from "../error/sim-secrets-manager.error.js";

const dialect: SimScheduleDialect = {
  cronFields: awsCronFieldSpecs,
  requiresRateAgreement: false,
  allowsOneTime: false,
};

/**
 * The refusal of a ScheduleExpression Secrets Manager does not take.
 */
export function simSecretsManagerInvalidSchedule(
  source: string,
  reason: string,
): Error {
  return new SimSecretsManagerInvalidParameterException(
    `ScheduleExpression '${source}' is not valid: ${reason}`,
  );
}

/**
 * A cron expression with the start of its hours written out.
 *
 * Secrets Manager takes `/8` for every eight hours from midnight.
 */
function withHoursStart(source: string): string {
  return source.replace(/^cron\(0 \//u, "cron(0 0/");
}

/**
 * The hours a cron ScheduleExpression opens its windows at.
 */
export interface SimSecretsManagerCronHours {
  /** The fewest hours between two windows of one day. */
  readonly shortestGap: number;

  /** The hour the last window of a day opens at. */
  readonly last: number;
}

/**
 * Read the hours of a cron ScheduleExpression that has already been read as a
 * schedule.
 *
 * Hours written as increments start again each day, so the last window of one
 * day can open close to the first of the next. The gap leaves that out.
 */
export function simSecretsManagerCronHours(
  source: string,
): SimSecretsManagerCronHours {
  const [, written = ""] = withHoursStart(source).split(" ", 2);
  const spec = awsCronFieldSpecs.find(({ name }) => name === "hours");
  assertDefined(spec, "The AWS cron dialect has an hours field");
  const field = SimCronField.of(spec, written);
  let shortestGap = Infinity;
  let last = -Infinity;

  for (let hour = spec.minimum; hour <= spec.maximum; hour += 1) {
    if (!field.allows(hour)) {
      continue;
    }

    shortestGap = Math.min(shortestGap, hour - last);
    last = hour;
  }

  return { shortestGap, last };
}

/**
 * Read the fields of a cron ScheduleExpression.
 */
export function simSecretsManagerCronSchedule(source: string): SimSchedule {
  try {
    return SimSchedule.of(withHoursStart(source), dialect);
  } catch (error) {
    if (error instanceof SimUnsimulatedScheduleExpressionError) {
      throw new SimSecretsManagerUnsimulatedScheduleException(
        `ScheduleExpression '${source}' is not simulated: ${error.message}`,
      );
    }

    /* v8 ignore next 3 -- the schedule parser raises nothing else */
    if (!(error instanceof SimScheduleExpressionError)) {
      throw error;
    }

    throw simSecretsManagerInvalidSchedule(source, error.message);
  }
}
