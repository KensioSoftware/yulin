import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import type { SimAwsAccountId } from "../../../aws/sim-aws-account.js";
import type { AwsRegionName } from "../../../aws/sim-aws-region.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { simScopeIamAuthZ } from "../../../iam/authorize/sim-iam-region-auth-z.js";
import { SimSnsServicePublishAuthorizer } from "../../../sns/command/authorize/sim-sns-service-publish-authorizer.js";
import { parseSnsTopicArn } from "../../../sns/topic/sim-sns-topic-arn.js";
import type { SimSesSnsEventTarget } from "../../configuration-set/event-destination/sim-ses-event-destination.js";
import {
  SimSesEventDeliveryError,
  SimSesEventNotPermittedError,
} from "../../error/sim-ses-event-delivery.error.js";
import type { SimSesSendingEvent } from "../sim-ses-sending-event.js";
import { simSesServicePrincipal } from "./sim-ses-event-service-principal.js";

/**
 * The subject SES publishes every sending event with.
 */
const eventSubject = "Amazon SES Email Event Notification";

interface SimSesSnsEventDeliveryProperties {
  readonly simAws: SimAws;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * Publishes sending events to an SNS topic, as the SES service principal.
 *
 * The topic's own policy is what lets SES in. It sees the configuration set as
 * `aws:SourceArn` and the sending Account as `aws:SourceAccount`.
 */
export class SimSesSnsEventDelivery {
  readonly #simAws: SimAws;
  readonly #accountRegionScope: SimAwsAccountRegionScope;

  constructor(properties: SimSesSnsEventDeliveryProperties) {
    this.#simAws = properties.simAws;
    this.#accountRegionScope = properties.accountRegionScope;
  }

  async deliver(
    target: SimSesSnsEventTarget,
    event: SimSesSendingEvent,
  ): Promise<void> {
    const { topicArn } = target;
    const location = parseSnsTopicArn(topicArn);

    if (location === undefined) {
      throw missingTopic(topicArn);
    }

    const scope = this.#simAws.accountRegionScope(
      location.accountId as SimAwsAccountId,
      location.regionName as AwsRegionName,
    );
    const topic = scope.sns().findTopic(location.name);

    if (topic === undefined) {
      throw missingTopic(topicArn);
    }

    const source = {
      sourceArn: event.configurationSetArn,
      sourceAccount: this.#accountRegionScope.accountId,
    };
    const decision = new SimSnsServicePublishAuthorizer({
      iam: simScopeIamAuthZ(scope),
    }).authorize({
      topic,
      servicePrincipal: simSesServicePrincipal,
      ...source,
    });

    if (decision.isDenied) {
      throw new SimSesEventNotPermittedError(
        `The topic policy of ${topicArn} does not allow ` +
          `${simSesServicePrincipal} to publish to it for ` +
          `${event.configurationSetArn}. Grant it sns:Publish.`,
      );
    }

    await scope.sns().publish(
      {
        input: {
          TopicArn: topicArn,
          Subject: eventSubject,
          Message: JSON.stringify(event.record),
        },
      },
      {
        caller: { kind: "service", service: simSesServicePrincipal },
        ...source,
      },
    );
  }
}

function missingTopic(topicArn: string): SimSesEventDeliveryError {
  return new SimSesEventDeliveryError(
    `${topicArn} is not a simulated SNS topic.`,
  );
}
