import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import { makeSimAwsAccountRootPrincipal } from "../../../aws/caller/sim-aws-account-root-principal.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { SimAwsCloudWatchAlarmFunctions } from "./sim-aws-cloudwatch-alarm-functions.js";
import { SimAwsCloudWatchAlarmTopics } from "./sim-aws-cloudwatch-alarm-topics.js";
import { simCloudWatchAlarmActionKind } from "./sim-cloudwatch-alarm-action-kind.js";
import type {
  SimCloudWatchAlarmNotification,
  SimCloudWatchAlarmStateChange,
  SimCloudWatchAlarmTargets,
} from "./sim-cloudwatch-alarm-targets.js";

interface SimAwsCloudWatchAlarmTargetsProperties {
  readonly simAws: SimAws;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * The other simulated services an alarm reaches: SNS topics, Lambda functions
 * and the default event bus.
 *
 * Each is looked up when the alarm changes state. Reaching another service
 * while this one is being constructed is a cycle.
 */
export class SimAwsCloudWatchAlarmTargets implements SimCloudWatchAlarmTargets {
  readonly #simAws: SimAws;
  readonly #accountRegionScope: SimAwsAccountRegionScope;
  readonly #topics: SimAwsCloudWatchAlarmTopics;
  readonly #functions: SimAwsCloudWatchAlarmFunctions;

  constructor(properties: SimAwsCloudWatchAlarmTargetsProperties) {
    this.#simAws = properties.simAws;
    this.#accountRegionScope = properties.accountRegionScope;
    this.#topics = new SimAwsCloudWatchAlarmTopics(properties);
    this.#functions = new SimAwsCloudWatchAlarmFunctions(properties);
  }

  /**
   * Publish to the topic an action names, or invoke the function.
   */
  async notify(notification: SimCloudWatchAlarmNotification): Promise<void> {
    await (simCloudWatchAlarmActionKind(notification.actionArn) === "lambda"
      ? this.#functions.invoke(notification)
      : this.#topics.publish(notification));
  }

  /**
   * Put the change on the default bus of the alarm's account and region.
   *
   * The Account root is named as the caller. An AWS service puts its events on
   * that bus without being granted anything.
   */
  async publish(change: SimCloudWatchAlarmStateChange): Promise<void> {
    const { accountId, regionName } = this.#accountRegionScope;

    await this.#simAws
      .accountRegionScope(accountId, regionName)
      .eventBridge()
      .putEvents(
        {
          input: {
            Entries: [
              {
                Source: "aws.cloudwatch",
                DetailType: "CloudWatch Alarm State Change",
                Time: change.at,
                Resources: [change.alarmArn],
                Detail: JSON.stringify(change.detail),
              },
            ],
          },
        },
        { caller: makeSimAwsAccountRootPrincipal(accountId) },
      );
  }
}
