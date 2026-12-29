import {
  DeleteLogStreamCommand,
  DescribeLogStreamsCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEquals,
  assertInstanceOf,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simLogsGroupName,
  simLogsWithStreams,
} from "../../../../../test/logs/log-group-fixture.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import { SimLogsResourceNotFoundException } from "../../error/sim-logs.error.js";

describe("SimLogs DeleteLogStream", () => {
  it("removes one stream and leaves the others", async () => {
    // Given a log group with two streams.
    const [kept, removed] = [faker.string.uuid(), faker.string.uuid()];
    const logs = await simLogsWithStreams([kept, removed]);

    // When one is deleted.
    await logs.deleteLogStream(
      new DeleteLogStreamCommand({
        logGroupName: simLogsGroupName,
        logStreamName: removed,
      }),
    );

    // Then only the other is listed.
    const { logStreams } = await logs.describeLogStreams(
      new DescribeLogStreamsCommand({ logGroupName: simLogsGroupName }),
    );

    assertArrayEquals(
      logStreams?.map((stream) => stream.logStreamName),
      [kept],
    );
  });

  it("refuses a stream that is not there", async () => {
    // Given a log group with no streams.
    const logs = await simLogsWithStreams([]);

    // When a stream is deleted from it.
    const error = await assertThrowsErrorAsync(
      async () =>
        await logs.deleteLogStream(
          new DeleteLogStreamCommand({
            logGroupName: simLogsGroupName,
            logStreamName: faker.string.uuid(),
          }),
        ),
    );

    // Then the stream is reported missing.
    assertInstanceOf(error, SimLogsResourceNotFoundException);
  });

  it("authorizes against the ARN of the stream", async () => {
    // Given a role allowed to delete one stream.
    const simAws = new SimAws();
    const RoleName = `cleaner-${faker.string.uuid()}`;
    const allowed = faker.string.uuid();
    const scope = {
      accountId: simAws.defaultAccountId,
      regionName: simAws.defaultRegionName,
    };
    const { Role } = await simAws.iam().createRole(
      new CreateRoleCommand({
        RoleName,
        AssumeRolePolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: {
            Effect: "Allow",
            Principal: { Service: "lambda.amazonaws.com" },
            Action: "sts:AssumeRole",
          },
        }),
      }),
    );

    await simAws.iam().putRolePolicy(
      new PutRolePolicyCommand({
        RoleName,
        PolicyName: "DeleteOne",
        PolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: {
            Effect: "Allow",
            Action: "logs:DeleteLogStream",
            Resource: `arn:aws:logs:${scope.regionName}:${scope.accountId}:log-group:${simLogsGroupName}:log-stream:${allowed}`,
          },
        }),
      }),
    );

    const deleting = async (logStreamName: string): Promise<Error> =>
      await assertThrowsErrorAsync(
        async () =>
          await simAws.logs().deleteLogStream(
            new DeleteLogStreamCommand({
              logGroupName: simLogsGroupName,
              logStreamName,
            }),
            { caller: { kind: "arn", arn: Role.Arn } },
          ),
      );

    // When it deletes that stream, and another.
    // Then the first gets as far as the missing log group, and the second is
    // denied before it.
    assertInstanceOf(await deleting(allowed), SimLogsResourceNotFoundException);
    assertInstanceOf(await deleting(faker.string.uuid()), SimIamAccessDenied);
  });
});
