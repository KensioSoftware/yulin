/**
 * Sending a short message to phones and a full one everywhere else.
 */

import {
  CreateTopicCommand,
  PublishCommand,
  SubscribeCommand,
} from "@aws-sdk/client-sns";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sns = simAws.sns();

const { TopicArn } = await sns.createTopic(
  new CreateTopicCommand({ Name: "orders" }),
);

await sns.subscribe(
  new SubscribeCommand({
    TopicArn,
    Protocol: "sms",
    Endpoint: "+447700900123",
  }),
);

const order = { id: "order-1", status: "shipped" };
const messages = {
  default: JSON.stringify(order),
  sms: "Your order has shipped",
};

await sns.publish(
  new PublishCommand({
    TopicArn,
    MessageStructure: "json",
    Message: JSON.stringify(messages),
  }),
);
await simAws.backgroundTasksComplete();

console.log(sns.sentSmsMessages()[0]?.message); // "Your order has shipped"
