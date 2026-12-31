/**
 * Finding out why an event never arrived.
 */

import {
  CreateConfigurationSetCommand,
  CreateConfigurationSetEventDestinationCommand,
  SendEmailCommand,
} from "@aws-sdk/client-sesv2";
import { CreateTopicCommand } from "@aws-sdk/client-sns";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ses = simAws.sesV2();

// This topic has the default policy. It does not admit SES.
const { TopicArn } = await simAws
  .sns()
  .createTopic(new CreateTopicCommand({ Name: "sends" }));

await ses.createConfigurationSet(
  new CreateConfigurationSetCommand({ ConfigurationSetName: "transactional" }),
);
await ses.createConfigurationSetEventDestination(
  new CreateConfigurationSetEventDestinationCommand({
    ConfigurationSetName: "transactional",
    EventDestinationName: "sends",
    EventDestination: {
      Enabled: true,
      MatchingEventTypes: ["SEND"],
      SnsDestination: { TopicArn },
    },
  }),
);

ses.verifyIdentity("example.com");

await ses.sendEmail(
  new SendEmailCommand({
    FromEmailAddress: "hello@example.com",
    Destination: { ToAddresses: ["success@simulator.amazonses.com"] },
    ConfigurationSetName: "transactional",
    Content: {
      Simple: {
        Subject: { Data: "Welcome" },
        Body: { Text: { Data: "Hi there" } },
      },
    },
  }),
);

await simAws.backgroundTasksComplete();

const [failure] = ses.eventDeliveryFailures();

// "sends" "SEND"
console.log(failure?.eventDestinationName, failure?.eventType);
