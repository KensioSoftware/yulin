/**
 * A Kinesis or Firehose stream for a subscription filter to deliver to, with
 * the role CloudWatch Logs reaches it through.
 *
 * The role is the part every one of these tests needs and few are about. AWS
 * asks for a trust policy naming `logs.amazonaws.com` and a permission on the
 * stream, and refuses `PutSubscriptionFilter` without either.
 */

import { gunzipSync } from "node:zlib";

import {
  GetRecordsCommand,
  GetShardIteratorCommand,
  ListShardsCommand,
} from "@aws-sdk/client-kinesis";
import { faker } from "@faker-js/faker";
import { AsyncMappedFactory } from "@kensio/part-factory";

import type { SimAws } from "../../src/service/aws/sim-aws.js";
import { simIamPolicyDocumentFactory } from "../../src/service/iam/policy/sim-iam-policy-document.factory.js";
import type { SimIamPolicyDocumentCondition } from "../../src/service/iam/policy/sim-iam-policy.js";
import type { SimLogsSubscriptionEventDocument } from "../../src/service/logs/subscription/sim-logs-subscription-event.js";

/**
 * What a test says about the role a subscription filter names.
 */
export interface SimLogsSubscriptionRoleInput {
  readonly roleName: string;
  readonly trusted: string;
  readonly condition: SimIamPolicyDocumentCondition | undefined;
  readonly action: string;
  readonly resource: string;
}

/**
 * Creates a role CloudWatch Logs may assume, and answers with its ARN.
 */
export const simLogsSubscriptionRoleFactory = new AsyncMappedFactory<
  SimLogsSubscriptionRoleInput,
  string,
  SimAws
>(
  () => ({
    roleName: `logs-to-stream-${faker.string.alphanumeric(8)}`,
    trusted: "logs.amazonaws.com",
    condition: undefined,
    action: "kinesis:PutRecord",
    resource: "*",
  }),
  async (input, simAws) => {
    const { Role } = await simAws.iam().createRole({
      input: {
        RoleName: input.roleName,
        AssumeRolePolicyDocument: simIamPolicyDocumentFactory.make({
          Statement: {
            Principal: { Service: input.trusted },
            Action: "sts:AssumeRole",
            Condition: input.condition,
          },
        }),
      },
    });

    await simAws.iam().putRolePolicy({
      input: {
        RoleName: input.roleName,
        PolicyName: "WriteToStream",
        PolicyDocument: simIamPolicyDocumentFactory.make({
          Statement: { Action: input.action, Resource: input.resource },
        }),
      },
    });

    return Role.Arn;
  },
);

/**
 * One record a subscription filter put on a Kinesis stream.
 */
export interface SimLogsStreamedRecord {
  readonly partitionKey: string | undefined;
  readonly document: SimLogsSubscriptionEventDocument;
}

/**
 * Every record on a single-shard Kinesis stream, gunzipped.
 */
export async function simLogsStreamedRecords(
  simAws: SimAws,
  streamName: string,
): Promise<readonly SimLogsStreamedRecord[]> {
  const { Shards } = await simAws
    .kinesis()
    .listShards(new ListShardsCommand({ StreamName: streamName }));
  const { ShardIterator } = await simAws.kinesis().getShardIterator(
    new GetShardIteratorCommand({
      StreamName: streamName,
      ShardId: Shards.at(0)?.ShardId ?? "",
      ShardIteratorType: "TRIM_HORIZON",
    }),
  );
  const { Records } = await simAws
    .kinesis()
    .getRecords(new GetRecordsCommand({ ShardIterator }));

  return Records.map((record) => ({
    partitionKey: record.PartitionKey,
    document: simLogsStreamedDocument(record.Data),
  }));
}

/**
 * The document a stream record holds, which is gzipped and nothing else.
 */
export function simLogsStreamedDocument(
  data: Uint8Array,
): SimLogsSubscriptionEventDocument {
  return JSON.parse(
    gunzipSync(data).toString("utf8"),
  ) as SimLogsSubscriptionEventDocument;
}
