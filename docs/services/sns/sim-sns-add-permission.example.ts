/**
 * Letting another account publish to a topic, and taking that back.
 */

import {
  AddPermissionCommand,
  CreateTopicCommand,
  GetTopicAttributesCommand,
  RemovePermissionCommand,
} from "@aws-sdk/client-sns";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sns = simAws.sns();

const { TopicArn } = await sns.createTopic(
  new CreateTopicCommand({ Name: "orders" }),
);

await sns.addPermission(
  new AddPermissionCommand({
    TopicArn,
    Label: "partner-publish",
    AWSAccountId: ["111122223333"],
    ActionName: ["Publish"],
  }),
);

const { Attributes } = await sns.getTopicAttributes(
  new GetTopicAttributesCommand({ TopicArn }),
);
const policy = JSON.parse(Attributes?.["Policy"] ?? "{}") as {
  Statement: { Sid: string; Action: string | string[] }[];
};

console.log(policy.Statement[0]?.Sid); // "partner-publish"

await sns.removePermission(
  new RemovePermissionCommand({ TopicArn, Label: "partner-publish" }),
);
