import {
  CreateAccessKeyCommand,
  CreateUserCommand,
  PutUserPolicyCommand,
} from "@aws-sdk/client-iam";
import {
  AddPermissionCommand,
  CreateTopicCommand,
  PublishBatchCommand,
  PublishCommand,
  RemovePermissionCommand,
  SNSClient,
} from "@aws-sdk/client-sns";
import {
  assertIdentical,
  assertNonNullable,
  assertStringIncludes,
  assertUndefined,
} from "@kensio/smartass";
import { afterAll, beforeAll, describe, it } from "vitest";

import { SimAwsLocalServer } from "../../../serve/index.js";
import { SimAws } from "../../aws/sim-aws.js";

describe("Serving simulated SNS topic settings on an endpoint URL", () => {
  const simAws = new SimAws();
  const srv = new SimAwsLocalServer({ simAws });

  let endpoint: string;
  let client: SNSClient;

  beforeAll(async () => {
    await srv.listen();
    endpoint = `http://localhost:${srv.port}`;

    const simIam = simAws.iam();
    await simIam.createUser(new CreateUserCommand({ UserName: "Publisher" }));
    await simIam.putUserPolicy(
      new PutUserPolicyCommand({
        UserName: "Publisher",
        PolicyName: "Everything",
        PolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: { Effect: "Allow", Action: "*", Resource: "*" },
        }),
      }),
    );
    const created = await simIam.createAccessKey(
      new CreateAccessKeyCommand({ UserName: "Publisher" }),
    );

    client = new SNSClient({
      region: simAws.defaultRegionName,
      endpoint,
      credentials: {
        accessKeyId: created.AccessKey.AccessKeyId,
        secretAccessKey: created.AccessKey.SecretAccessKey,
      },
    });
  });

  afterAll(async () => {
    await srv.close();
  });

  it("numbers what is published to a FIFO topic", async () => {
    // Given a FIFO topic made over the endpoint
    const { TopicArn: topicArn } = await client.send(
      new CreateTopicCommand({
        Name: "served.fifo",
        Attributes: { FifoTopic: "true" },
      }),
    );
    const ordered = {
      Message: "order-1",
      MessageGroupId: "customer-1",
      MessageDeduplicationId: "order-1",
    };

    // When a message is published, and repeated in a batch
    const published = await client.send(
      new PublishCommand({ TopicArn: topicArn, ...ordered }),
    );
    const repeated = await client.send(
      new PublishBatchCommand({
        TopicArn: topicArn,
        PublishBatchRequestEntries: [{ Id: "one", ...ordered }],
      }),
    );

    // Then both answers carry the sequence number of the one message
    assertNonNullable(published.SequenceNumber, "the sequence number");
    assertIdentical(
      repeated.Successful?.[0]?.SequenceNumber,
      published.SequenceNumber,
    );
  });

  it("adds and removes a topic permission", async () => {
    // Given a topic made over the endpoint
    const { TopicArn: topicArn } = await client.send(
      new CreateTopicCommand({ Name: "shared" }),
    );

    // When another account is allowed to publish to it
    await client.send(
      new AddPermissionCommand({
        TopicArn: topicArn,
        Label: "partners",
        AWSAccountId: ["222222222222"],
        ActionName: ["Publish"],
      }),
    );

    // Then the topic policy says so, until the permission is removed
    const policy = simAws.sns().findTopic("shared")?.attributes.policy?.value;
    assertStringIncludes(policy ?? "", "222222222222");

    await client.send(
      new RemovePermissionCommand({ TopicArn: topicArn, Label: "partners" }),
    );
    assertUndefined(simAws.sns().findTopic("shared")?.attributes.policy);
  });
});
