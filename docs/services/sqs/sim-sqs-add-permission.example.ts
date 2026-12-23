/**
 * Sharing a queue with another account, and reading the policy that does it.
 */

import {
  AddPermissionCommand,
  CreateQueueCommand,
  GetQueueAttributesCommand,
  RemovePermissionCommand,
} from "@aws-sdk/client-sqs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const sqs = simAws.sqs();

const { QueueUrl } = await sqs.createQueue(
  new CreateQueueCommand({ QueueName: "orders" }),
);

await sqs.addPermission(
  new AddPermissionCommand({
    QueueUrl,
    Label: "partner",
    AWSAccountIds: ["222222222222"],
    Actions: ["SendMessage"],
  }),
);

const shared = await sqs.getQueueAttributes(
  new GetQueueAttributesCommand({ QueueUrl, AttributeNames: ["Policy"] }),
);

console.log(shared.Attributes?.["Policy"]?.includes("SQS:SendMessage")); // true

await sqs.removePermission(
  new RemovePermissionCommand({ QueueUrl, Label: "partner" }),
);

const unshared = await sqs.getQueueAttributes(
  new GetQueueAttributesCommand({ QueueUrl, AttributeNames: ["Policy"] }),
);

console.log(unshared.Attributes); // undefined
