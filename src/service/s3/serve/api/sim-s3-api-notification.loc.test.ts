import {
  CreateBucketCommand,
  GetBucketNotificationConfigurationCommand,
  PutBucketNotificationConfigurationCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { CreateTopicCommand } from "@aws-sdk/client-sns";
import {
  assertArrayLength,
  assertNonNullable,
  assertObjectEquals,
  assertUndefined,
} from "@kensio/smartass";
import { afterAll, beforeAll, describe, it } from "vitest";

import { SimAwsLocalServer } from "../../../../serve/index.js";
import { SimAws } from "../../../aws/sim-aws.js";

describe("Serving a simulated S3 notification configuration", () => {
  const simAws = new SimAws();
  const srv = new SimAwsLocalServer({ simAws });

  let client: S3Client;

  beforeAll(async () => {
    await srv.listen();
    client = await srvClient();
  });

  afterAll(async () => {
    await srv.close();
  });

  /**
   * An S3 client signing as a User allowed to do anything.
   */
  async function srvClient(): Promise<S3Client> {
    const simIam = simAws.iam();
    await simIam.createUser({ input: { UserName: "configurer" } });
    await simIam.putUserPolicy({
      input: {
        UserName: "configurer",
        PolicyName: "served",
        PolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: { Effect: "Allow", Action: "*", Resource: "*" },
        }),
      },
    });
    const { AccessKey } = await simIam.createAccessKey({
      input: { UserName: "configurer" },
    });
    assertNonNullable(AccessKey.AccessKeyId);
    assertNonNullable(AccessKey.SecretAccessKey);

    return new S3Client({
      region: simAws.defaultRegionName,
      endpoint: `http://localhost:${srv.port}`,
      forcePathStyle: true,
      credentials: {
        accessKeyId: AccessKey.AccessKeyId,
        secretAccessKey: AccessKey.SecretAccessKey,
      },
    });
  }

  it("round-trips the EventBridge switch and a key filter", async () => {
    // Given a Bucket, and a topic for one of its destinations.
    await client.send(new CreateBucketCommand({ Bucket: "configured" }));
    const { TopicArn } = await simAws
      .sns()
      .createTopic(new CreateTopicCommand({ Name: "uploads" }));
    const filter = {
      FilterRules: [{ Name: "prefix" as const, Value: "raw/" }],
    };

    // When both destinations are configured through the endpoint.
    await client.send(
      new PutBucketNotificationConfigurationCommand({
        Bucket: "configured",
        SkipDestinationValidation: true,
        NotificationConfiguration: {
          EventBridgeConfiguration: {},
          TopicConfigurations: [
            {
              TopicArn,
              Events: ["s3:ObjectCreated:*"],
              Filter: { Key: filter },
            },
          ],
        },
      }),
    );

    // Then both are read back, and the filter with them.
    const read = await client.send(
      new GetBucketNotificationConfigurationCommand({ Bucket: "configured" }),
    );
    assertNonNullable(read.EventBridgeConfiguration);
    assertArrayLength(read.TopicConfigurations ?? [], 1);
    const rules = read.TopicConfigurations?.[0]?.Filter?.Key?.FilterRules;
    assertObjectEquals(rules?.[0], {
      Name: rules?.[0]?.Name,
      Value: "raw/",
    });
  });

  it("leaves EventBridge out of a configuration without it", async () => {
    // Given a Bucket nobody has configured.
    await client.send(new CreateBucketCommand({ Bucket: "unconfigured" }));

    // When its configuration is read through the endpoint.
    const read = await client.send(
      new GetBucketNotificationConfigurationCommand({
        Bucket: "unconfigured",
      }),
    );

    // Then EventBridge is off.
    assertUndefined(read.EventBridgeConfiguration);
  });
});
