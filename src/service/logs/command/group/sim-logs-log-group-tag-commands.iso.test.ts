import {
  CloudWatchLogsClient,
  CreateLogGroupCommand,
  ListTagsForResourceCommand,
  ListTagsLogGroupCommand,
  TagLogGroupCommand,
  UntagLogGroupCommand,
} from "@aws-sdk/client-cloudwatch-logs";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertInstanceOf,
  assertNonNullable,
  assertObjectEquals,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimSdk } from "../../../../sdk/index.js";
import { SimAws } from "../../../aws/sim-aws.js";
import { SimLogsResourceNotFoundException } from "../../error/sim-logs.error.js";

/* oxlint-disable typescript/no-deprecated -- the deprecated commands are what is under test */
describe("SimLogsLogGroupTagCommands", () => {
  it("shares its tags with the commands that take an ARN", async () => {
    // Given a tagged log group reached through an intercepted client.
    using simSdk = new SimSdk();
    simSdk.intercept(CloudWatchLogsClient);

    const client = new CloudWatchLogsClient({
      region: simSdk.simAws.defaultRegionName,
    });
    const logGroupName = `/orders/${faker.string.uuid()}`;
    const team = faker.company.name().replaceAll(/[^A-Za-z]/gu, "");

    await client.send(
      new CreateLogGroupCommand({ logGroupName, tags: { team: "unknown" } }),
    );

    // When the older commands add, replace and remove tags.
    await client.send(
      new TagLogGroupCommand({ logGroupName, tags: { team, stage: "test" } }),
    );
    await client.send(
      new UntagLogGroupCommand({ logGroupName, tags: ["stage"] }),
    );

    // Then both ways of listing agree.
    const older = await client.send(
      new ListTagsLogGroupCommand({ logGroupName }),
    );
    const resourceArn = simSdk.simAws
      .logs()
      .findLogGroup(logGroupName)?.logGroupArn;

    assertNonNullable(resourceArn);

    const newer = await client.send(
      new ListTagsForResourceCommand({ resourceArn }),
    );

    assertObjectEquals(older.tags ?? {}, { team });
    assertObjectEquals(newer.tags ?? {}, { team });
  });

  it("changes nothing for a request naming no tags", async () => {
    // Given an untagged log group.
    const logs = new SimAws().logs();
    const logGroupName = `/orders/${faker.string.uuid()}`;

    await logs.createLogGroup(new CreateLogGroupCommand({ logGroupName }));

    // When requests from JavaScript leave the tags out.
    await logs.tagLogGroup({ input: { logGroupName } });
    await logs.untagLogGroup({ input: { logGroupName } });

    // Then the group is still untagged.
    const { tags } = await logs.listTagsLogGroup(
      new ListTagsLogGroupCommand({ logGroupName }),
    );

    assertObjectEquals(tags, {});
  });

  it("refuses a log group that is not there", async () => {
    // Given a simulation with no log groups.
    const logs = new SimAws().logs();

    // When one is tagged.
    const error = await assertThrowsErrorAsync(
      async () =>
        await logs.tagLogGroup(
          new TagLogGroupCommand({
            logGroupName: `/orders/${faker.string.uuid()}`,
            tags: { stage: "test" },
          }),
        ),
    );

    // Then the group is reported missing.
    assertInstanceOf(error, SimLogsResourceNotFoundException);
  });
});
