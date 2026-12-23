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
 * Read the fields of a cron ScheduleExpression.
 */
export function simSecretsManagerCronSchedule(source: string): SimSchedule {
  try {
    return SimSchedule.of(source, dialect);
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
