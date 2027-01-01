import type {
  SimAwsAccountRegionContainer,
  SimAwsAccountRegionScope,
} from "../../../aws/sim-aws-account-region-scope.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { parseSnsTopicArn } from "../../../sns/topic/sim-sns-topic-arn.js";
import type { SimCloudWatchAlarmNotification } from "./sim-cloudwatch-alarm-targets.js";

const servicePrincipal = "cloudwatch.amazonaws.com";

interface SimAwsCloudWatchAlarmTopicsProperties {
  readonly simAws: SimAws;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * The simulated SNS topics an alarm's actions publish to.
 *
 * Real CloudWatch requires an alarm's SNS topic to be in the same Account and
 * Region as the alarm, so a topic ARN naming another one reaches nothing here
 * either, and says so rather than passing quietly.
 */
export class SimAwsCloudWatchAlarmTopics {
  readonly #simAws: SimAws;
  readonly #accountRegionScope: SimAwsAccountRegionScope;

  constructor(properties: SimAwsCloudWatchAlarmTopicsProperties) {
    this.#simAws = properties.simAws;
    this.#accountRegionScope = properties.accountRegionScope;
  }

  /**
   * Publish one notification to the topic an action names.
   *
   * It goes through the ordinary Publish path and fans out to the topic's
   * subscriptions as an SDK caller's message would.
   *
   * A topic with a policy of its own has to admit CloudWatch as a service. A
   * topic without one has the default policy, which admits any alarm in the
   * topic's own account. Simulated SNS holds no document for that policy, and
   * the Account root stands in for it.
   */
  async publish(notification: SimCloudWatchAlarmNotification): Promise<void> {
    const { actionArn, alarmArn, subject, message } = notification;
    const { accountId } = this.#accountRegionScope;
    const sns = this.#scopeOf(actionArn).sns();
    const topic = sns.findTopic(parseSnsTopicArn(actionArn)?.name ?? "");
    const hasOwnPolicy = topic?.attributes.policy !== undefined;

    await sns.publish(
      { input: { TopicArn: actionArn, Subject: subject, Message: message } },
      hasOwnPolicy
        ? {
            caller: { kind: "service", service: servicePrincipal },
            sourceArn: alarmArn,
            sourceAccount: accountId,
          }
        : undefined,
    );
  }

  #scopeOf(topicArn: string): SimAwsAccountRegionContainer {
    const { accountId, regionName } = this.#accountRegionScope;
    const location = parseSnsTopicArn(topicArn);

    if (
      location === undefined ||
      location.accountId !== accountId ||
      location.regionName !== regionName
    ) {
      throw new Error(
        `${topicArn} is not an SNS topic in ${accountId} ${regionName}, ` +
          `which is where this alarm is. An alarm notifies a topic in its own ` +
          `account and region.`,
      );
    }

    return this.#simAws.accountRegionScope(accountId, regionName);
  }
}
