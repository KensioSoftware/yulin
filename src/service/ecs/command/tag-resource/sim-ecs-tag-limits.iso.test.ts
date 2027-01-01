import {
  ListTagsForResourceCommand,
  RunTaskCommand,
  TagResourceCommand,
  UntagResourceCommand,
} from "@aws-sdk/client-ecs";
import {
  assertArrayLength,
  assertInstanceOf,
  assertNonNullable,
  assertObjectEquals,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { simEcsClusterFactory } from "../../cluster/sim-ecs-cluster.factory.js";
import { SimEcsInvalidParameterException } from "../../error/sim-ecs.error.js";
import { simEcsRegisteredTaskDefinitionFactory } from "../../task-definition/sim-ecs-registered-task-definition.factory.js";

describe("The limits on the tags of a simulated ECS resource", () => {
  const managed = { key: "aws:ecs:clusterName", value: "default" };

  /**
   * A task carrying one tag of its own and the one ECS manages.
   */
  async function givenAManagedTask(simAws: SimAws): Promise<string> {
    await simEcsClusterFactory.make({}, simAws);
    await simEcsRegisteredTaskDefinitionFactory.make({}, simAws);
    const run = await simAws.ecs().runTask(
      new RunTaskCommand({
        taskDefinition: "checkout",
        enableECSManagedTags: true,
        tags: [{ key: "team", value: "orders" }],
      }),
    );
    await simAws.backgroundTasksComplete();
    const taskArn = run.tasks?.[0]?.taskArn;
    assertNonNullable(taskArn);

    return taskArn;
  }

  it("leaves the tags ECS manages out of the fifty", async () => {
    // Given a task with one tag of its own and one that ECS manages.
    const simAws = new SimAws();
    const resourceArn = await givenAManagedTask(simAws);

    // When it is given forty-nine more.
    await simAws.ecs().tagResource(
      new TagResourceCommand({
        resourceArn,
        tags: Array.from({ length: 49 }, (_, index) => ({
          key: `k${String(index)}`,
        })),
      }),
    );

    // Then it has all of them.
    const listed = await simAws
      .ecs()
      .listTagsForResource(new ListTagsForResourceCommand({ resourceArn }));
    assertArrayLength(listed.tags, 51);
  });

  it.each([
    ["a key ECS manages", managed.key],
    ["an empty key", ""],
    ["a key no tag could have", "team!"],
  ])("removes nothing when asked to remove %s", async (_name, key) => {
    // Given a task with one tag of its own and one that ECS manages.
    const simAws = new SimAws();
    const resourceArn = await givenAManagedTask(simAws);

    // When its own tag is removed in the same request as the other key.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.ecs().untagResource(
          new UntagResourceCommand({
            resourceArn,
            tagKeys: ["team", key],
          }),
        ),
    );

    // Then the request is refused with both tags still there.
    assertInstanceOf(error, SimEcsInvalidParameterException);
    const listed = await simAws
      .ecs()
      .listTagsForResource(new ListTagsForResourceCommand({ resourceArn }));
    assertObjectEquals(listed.tags, [
      { key: "team", value: "orders" },
      managed,
    ]);
  });

  it("counts a character outside the basic plane once", async () => {
    // Given a tag at both limits, in letters UTF-16 takes two units for.
    const simAws = new SimAws();
    const { clusterArn: resourceArn } = await simEcsClusterFactory.make(
      {},
      simAws,
    );
    const tag = {
      key: "\u{10400}".repeat(128),
      value: "\u{10400}".repeat(256),
    };

    // When a cluster is given it.
    await simAws
      .ecs()
      .tagResource(new TagResourceCommand({ resourceArn, tags: [tag] }));

    // Then the cluster has it.
    const listed = await simAws
      .ecs()
      .listTagsForResource(new ListTagsForResourceCommand({ resourceArn }));
    assertObjectEquals(listed.tags, [tag]);
  });
});
