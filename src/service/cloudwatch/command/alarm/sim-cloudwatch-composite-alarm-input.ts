import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import { parseSimCloudWatchAlarmRule } from "../../alarm/composite/sim-cloudwatch-alarm-rule-parser.js";
import type { SimCloudWatchCompositeAlarmDefinition } from "../../alarm/sim-cloudwatch-alarm-definition.js";
import { simCloudWatchAlarmArn } from "../../alarm/sim-cloudwatch-alarm-arn.js";
import type { SimCloudWatchAlarmStore } from "../../alarm/sim-cloudwatch-alarm-store.js";
import {
  SimCloudWatchInvalidParameterValueException,
  SimCloudWatchUnsimulatedInputException,
  SimCloudWatchValidationError,
} from "../../error/sim-cloudwatch.error.js";
import type { SimPutCompositeAlarmCommandInput } from "./alarm.command.js";
import { readSimCloudWatchAlarmSettings } from "./sim-cloudwatch-alarm-action-input.js";
import { requiredSimCloudWatchValue } from "./sim-cloudwatch-alarm-numbers.js";

const maximumRuleLength = 10_240;
const maximumChildren = 100;

/**
 * Read what a composite alarm watches for.
 */
export function readSimCloudWatchCompositeAlarmDefinition(
  input: SimPutCompositeAlarmCommandInput,
  scope: SimAwsAccountRegionScope,
): SimCloudWatchCompositeAlarmDefinition {
  refuseSuppressor(input);

  const settings = readSimCloudWatchAlarmSettings(input);
  const text = requiredSimCloudWatchValue("AlarmRule", input.AlarmRule);

  if (text.length > maximumRuleLength) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The parameter AlarmRule must be at most ${maximumRuleLength} ` +
        `characters long.`,
    );
  }

  const rule = parseSimCloudWatchAlarmRule(text, (reference) =>
    childName(reference, scope),
  );

  if (rule.children.length > maximumChildren) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The parameter AlarmRule may refer to at most ${maximumChildren} alarms.`,
    );
  }

  return { ...settings, type: "CompositeAlarm", rule };
}

/**
 * Refuse a rule referring to an alarm that does not exist.
 */
export function requireSimCloudWatchChildren(
  { alarmName, rule }: SimCloudWatchCompositeAlarmDefinition,
  alarms: SimCloudWatchAlarmStore,
): void {
  const missing = rule.children.filter(
    (child) => alarms.findAny(child) === undefined,
  );

  if (missing.length > 0) {
    throw new SimCloudWatchValidationError(
      `Could not save the composite alarm ${alarmName} because its rule ` +
        `refers to alarms that do not exist: ${missing.join(", ")}.`,
    );
  }
}

/** The name behind a reference, which may be the alarm's whole ARN. */
function childName(reference: string, scope: SimAwsAccountRegionScope): string {
  if (!reference.startsWith("arn:")) {
    return reference;
  }

  const prefix = simCloudWatchAlarmArn(scope, "");

  if (!reference.startsWith(prefix)) {
    throw new SimCloudWatchInvalidParameterValueException(
      `The parameter AlarmRule refers to ${reference}, and a composite alarm ` +
        `only watches alarms in its own account and region.`,
    );
  }

  return reference.slice(prefix.length);
}

function refuseSuppressor(input: SimPutCompositeAlarmCommandInput): void {
  if (
    input.ActionsSuppressor !== undefined ||
    input.ActionsSuppressorWaitPeriod !== undefined ||
    input.ActionsSuppressorExtensionPeriod !== undefined
  ) {
    throw new SimCloudWatchUnsimulatedInputException(
      "The parameter ActionsSuppressor is not simulated: a composite alarm " +
        "here always carries out its actions.",
    );
  }
}
