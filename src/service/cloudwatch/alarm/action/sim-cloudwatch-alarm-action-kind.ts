/**
 * What an alarm action can reach here.
 */
export type SimCloudWatchAlarmActionKind = "sns" | "lambda";

/**
 * What an action's ARN names, or undefined for an action this simulation does
 * not carry out.
 */
export function simCloudWatchAlarmActionKind(
  actionArn: string,
): SimCloudWatchAlarmActionKind | undefined {
  if (actionArn.startsWith("arn:aws:sns:")) {
    return "sns";
  }

  return actionArn.startsWith("arn:aws:lambda:") ? "lambda" : undefined;
}
