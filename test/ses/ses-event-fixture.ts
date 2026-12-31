/**
 * A simulated SES publishing its sending events to an SNS topic with a queue
 * behind it, which is how most applications hear about a bounce.
 *
 * This lives under `test/` for the same reasons as `test/sns/topic-fixture.ts`.
 */

import {
  CreateConfigurationSetCommand,
  CreateConfigurationSetEventDestinationCommand,
  type EventDestinationDefinition,
  PutAccountDetailsCommand,
  type SendEmailCommandInput,
} from "@aws-sdk/client-sesv2";
import { assertNonNullable } from "@kensio/smartass";

import { SimAws } from "../../src/service/aws/sim-aws.js";
import type { SimSesEventRecord } from "../../src/service/ses/event/sim-ses-sending-event.js";
import type { SimSesV2 } from "../../src/service/ses/sim-ses-v2.js";
import { simIamPolicyDocumentFactory } from "../../src/service/iam/policy/sim-iam-policy-document.factory.js";
import { simSnsReceivedMessages } from "../sns/queue-fixture.js";
import { simSnsSubscribedQueue } from "../sns/subscription-fixture.js";
import { simAwsWithTopic } from "../sns/topic-fixture.js";

export const simSesEventSetName = "transactional";

/**
 * Every event type the simulator publishes.
 */
export const simSesPublishedEventTypes = [
  "SEND",
  "REJECT",
  "BOUNCE",
  "COMPLAINT",
  "DELIVERY",
  "RENDERING_FAILURE",
] as const;

/** A message that goes through the set the events are published from. */
export const simSesEventWelcome = {
  FromEmailAddress: "Welcome team <hello@example.com>",
  Destination: { ToAddresses: ["someone@example.org"] },
  ConfigurationSetName: simSesEventSetName,
  Content: {
    Simple: {
      Subject: { Data: "Welcome" },
      Body: { Text: { Data: "Hi there" } },
    },
  },
} satisfies SendEmailCommandInput;

/**
 * Make a simulated AWS whose SES is out of the sandbox, with `example.com`
 * verified and an empty configuration set.
 */
export async function simAwsSendingEmail(
  existing?: SimAws,
): Promise<{ readonly simAws: SimAws; readonly ses: SimSesV2 }> {
  const simAws = existing ?? new SimAws();
  const ses = simAws.sesV2();

  ses.verifyIdentity("example.com");
  await ses.putAccountDetails(
    new PutAccountDetailsCommand({
      MailType: "TRANSACTIONAL",
      WebsiteURL: "https://example.com",
      ProductionAccessEnabled: true,
    }),
  );
  await ses.createConfigurationSet(
    new CreateConfigurationSetCommand({
      ConfigurationSetName: simSesEventSetName,
    }),
  );

  return { simAws, ses };
}

/**
 * Give the set an enabled destination for every event the simulator publishes.
 */
export async function simSesPublishesTo(
  ses: SimSesV2,
  destination: EventDestinationDefinition,
): Promise<void> {
  await ses.createConfigurationSetEventDestination(
    new CreateConfigurationSetEventDestinationCommand({
      ConfigurationSetName: simSesEventSetName,
      EventDestinationName: "email-events",
      EventDestination: {
        Enabled: true,
        MatchingEventTypes: [...simSesPublishedEventTypes],
        ...destination,
      },
    }),
  );
}

export interface SimSesEventQueueFixture {
  readonly simAws: SimAws;
  readonly ses: SimSesV2;

  /** The events that have reached the queue since it was last asked. */
  readonly events: () => Promise<readonly SimSesEventRecord[]>;
}

/**
 * Publish the events of simulated SES to a topic, and read them off a queue.
 *
 * The topic policy is the one the SES documentation gives, unless a test wants
 * another.
 */
export async function simSesEventQueue(
  topicPolicy: string = simIamPolicyDocumentFactory.make({
    Statement: {
      Principal: { Service: "ses.amazonaws.com" },
      Action: "sns:Publish",
      Resource: "*",
      Condition: {
        StringEquals: { "AWS:SourceAccount": "888888888888" },
        StringLike: {
          "AWS:SourceArn": `arn:aws:ses:us-east-1:888888888888:configuration-set/${simSesEventSetName}`,
        },
      },
    },
  }),
): Promise<SimSesEventQueueFixture> {
  const { simAws, ses } = await simAwsSendingEmail();
  const { topicArn } = await simAwsWithTopic({ Policy: topicPolicy }, simAws);
  const { queueUrl } = await simSnsSubscribedQueue(
    simAws,
    "email-events",
    topicArn,
  );

  await simSesPublishesTo(ses, { SnsDestination: { TopicArn: topicArn } });

  return {
    simAws,
    ses,
    events: async (): Promise<readonly SimSesEventRecord[]> => {
      const messages = await simSnsReceivedMessages(simAws, queueUrl);

      return messages.map(({ Body }) => {
        assertNonNullable(Body);

        const envelope = JSON.parse(Body) as { readonly Message: string };

        return JSON.parse(envelope.Message) as SimSesEventRecord;
      });
    },
  };
}
