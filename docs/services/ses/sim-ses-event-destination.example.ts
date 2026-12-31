/**
 * Publishing bounces to a queue, through an SNS topic.
 */

import {
  CreateConfigurationSetCommand,
  CreateConfigurationSetEventDestinationCommand,
  SendEmailCommand,
} from "@aws-sdk/client-sesv2";
import { CreateTopicCommand, SubscribeCommand } from "@aws-sdk/client-sns";
import { CreateQueueCommand, ReceiveMessageCommand } from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws({ defaultAccountId: "111111111111" });
const ses = simAws.sesV2();
const topicArn = "arn:aws:sns:us-east-1:111111111111:bounces";
const queueArn = "arn:aws:sqs:us-east-1:111111111111:bounces";

const allow = (service: string, action: string, resource: string): string =>
  JSON.stringify({
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { Service: service },
        Action: action,
        Resource: resource,
      },
    ],
  });

// SES can publish to the topic, and the topic can write to the queue.
await simAws.sns().createTopic(
  new CreateTopicCommand({
    Name: "bounces",
    Attributes: {
      Policy: allow("ses.amazonaws.com", "sns:Publish", topicArn),
    },
  }),
);

const { QueueUrl } = await simAws.sqs().createQueue(
  new CreateQueueCommand({
    QueueName: "bounces",
    Attributes: {
      Policy: allow("sns.amazonaws.com", "sqs:SendMessage", queueArn),
    },
  }),
);

await simAws.sns().subscribe(
  new SubscribeCommand({
    TopicArn: topicArn,
    Protocol: "sqs",
    Endpoint: queueArn,
    Attributes: { RawMessageDelivery: "true" },
  }),
);

await ses.createConfigurationSet(
  new CreateConfigurationSetCommand({ ConfigurationSetName: "transactional" }),
);
await ses.createConfigurationSetEventDestination(
  new CreateConfigurationSetEventDestinationCommand({
    ConfigurationSetName: "transactional",
    EventDestinationName: "bounces",
    EventDestination: {
      Enabled: true,
      MatchingEventTypes: ["BOUNCE"],
      SnsDestination: { TopicArn: topicArn },
    },
  }),
);

ses.verifyIdentity("example.com");

await ses.sendEmail(
  new SendEmailCommand({
    FromEmailAddress: "hello@example.com",
    Destination: { ToAddresses: ["bounce@simulator.amazonses.com"] },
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

const { Messages } = await simAws
  .sqs()
  .receiveMessage(new ReceiveMessageCommand({ QueueUrl }));

const event = JSON.parse(Messages?.[0]?.Body ?? "{}") as {
  eventType: string;
  bounce: { bounceType: string };
};

// "Bounce" "Permanent"
console.log(event.eventType, event.bounce.bounceType);
