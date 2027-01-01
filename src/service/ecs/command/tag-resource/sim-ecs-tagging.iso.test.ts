import {
  DescribeServicesCommand,
  DescribeTasksCommand,
  ListTagsForResourceCommand,
  RunTaskCommand,
  type Tag,
  TagResourceCommand,
  UntagResourceCommand,
} from "@aws-sdk/client-ecs";
import {
  assertArrayEmpty,
  assertInstanceOf,
  assertNonNullable,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { simEcsClusterFactory } from "../../cluster/sim-ecs-cluster.factory.js";
import {
  SimEcsInvalidParameterException,
  SimEcsResourceNotFoundException,
} from "../../error/sim-ecs.error.js";
import { simEcsServiceFactory } from "../../service/sim-ecs-service.factory.js";
import { simEcsRegisteredTaskDefinitionFactory } from "../../task-definition/sim-ecs-registered-task-definition.factory.js";

describe("Tagging simulated ECS resources", () => {
  /**
   * One of each thing ECS tags, by its ARN.
   */
  async function givenOneOfEach(
    simAws: SimAws,
  ): Promise<Readonly<Record<string, string>>> {
    const cluster = await simEcsClusterFactory.make({}, simAws);
    const definition = await simEcsRegisteredTaskDefinitionFactory.make(
      {},
      simAws,
    );
    const service = await simEcsServiceFactory.make({}, simAws);
    const run = await simAws
      .ecs()
      .runTask(new RunTaskCommand({ taskDefinition: "checkout" }));

    return {
      cluster: cluster.clusterArn ?? "",
      definition: definition.taskDefinitionArn ?? "",
      service: service.serviceArn ?? "",
      task: run.tasks?.[0]?.taskArn ?? "",
    };
  }

  it.each(["cluster", "definition", "service", "task"])(
    "tags and untags a %s",
    async (kind) => {
      // Given one of each thing ECS tags.
      const simAws = new SimAws();
      const ecs = simAws.ecs();
      const arns = await givenOneOfEach(simAws);
      const resourceArn = new Map(Object.entries(arns)).get(kind);

      // When it is tagged twice over, and one key is taken off again.
      await ecs.tagResource(
        new TagResourceCommand({
          resourceArn,
          tags: [
            { key: "team", value: "orders" },
            { key: "stage", value: "test" },
          ],
        }),
      );
      await ecs.tagResource(
        new TagResourceCommand({
          resourceArn,
          tags: [{ key: "team", value: "payments" }],
        }),
      );
      await ecs.untagResource(
        new UntagResourceCommand({ resourceArn, tagKeys: ["stage", "none"] }),
      );

      // Then the last value of the key that is left is the one it has.
      const listed = await ecs.listTagsForResource(
        new ListTagsForResourceCommand({ resourceArn }),
      );
      assertObjectEquals(listed.tags, [{ key: "team", value: "payments" }]);
      await simAws.backgroundTasksComplete();
    },
  );

  it("reports the tags of a task and a service only when asked", async () => {
    // Given a tagged service and a tagged task.
    const simAws = new SimAws();
    const ecs = simAws.ecs();
    const { service = "", task = "" } = await givenOneOfEach(simAws);
    const tags = [{ key: "team", value: "orders" }];
    await ecs.tagResource(
      new TagResourceCommand({ resourceArn: service, tags }),
    );
    await ecs.tagResource(new TagResourceCommand({ resourceArn: task, tags }));

    // When each is described without its tags and then with them.
    const plain = await ecs.describeTasks(
      new DescribeTasksCommand({ tasks: [task] }),
    );
    const tagged = await ecs.describeTasks(
      new DescribeTasksCommand({ tasks: [task], include: ["TAGS"] }),
    );
    const services = await ecs.describeServices(
      new DescribeServicesCommand({ services: [service], include: ["TAGS"] }),
    );

    // Then the tags are there only for the requests that asked.
    assertArrayEmpty(plain.tasks?.[0]?.tags);
    assertObjectEquals(tagged.tasks?.[0]?.tags, tags);
    assertObjectEquals(services.services?.[0]?.tags, tags);
    await simAws.backgroundTasksComplete();
  });

  it("refuses to include anything but tags", async () => {
    // Given a running task.
    const simAws = new SimAws();
    const { task = "" } = await givenOneOfEach(simAws);

    // When it is described asking for something a task has not got.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.ecs().describeTasks({
          input: { tasks: [task], include: ["SETTINGS"] },
        }),
    );

    // Then the request is refused.
    assertInstanceOf(error, SimEcsInvalidParameterException);
    assertStringIncludes(error.message, "SETTINGS");
    await simAws.backgroundTasksComplete();
  });

  it.each<[string, readonly Tag[], string]>([
    ["a key AWS keeps for itself", [{ key: "AWS:x", value: "1" }], "aws:"],
    ["an empty key", [{ key: "", value: "1" }], "from 1 to 128"],
    ["a mark ECS takes in no key", [{ key: "team!" }], "a character other"],
    [
      "a mark ECS takes in no value",
      [{ key: "team", value: "orders!" }],
      "a character other",
    ],
    [
      "the same key twice",
      [
        { key: "team", value: "a" },
        { key: "team", value: "b" },
      ],
      "once",
    ],
    [
      "a value that is too long",
      [{ key: "team", value: "x".repeat(257) }],
      "more than 256",
    ],
    [
      "more tags than a resource takes",
      Array.from({ length: 51 }, (_, index) => ({ key: `k${String(index)}` })),
      "at most 50 tags",
    ],
  ])("refuses %s", async (_name, tags, message) => {
    // Given a cluster.
    const simAws = new SimAws();
    const { clusterArn } = await simEcsClusterFactory.make({}, simAws);

    // When it is given such tags.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.ecs().tagResource(
          new TagResourceCommand({
            resourceArn: clusterArn,
            tags: [...tags],
          }),
        ),
    );

    // Then the request is refused.
    assertInstanceOf(error, SimEcsInvalidParameterException);
    assertStringIncludes(error.message, message);
  });

  it("refuses the tag that would take a resource past fifty", async () => {
    // Given a cluster with as many tags as it can have.
    const simAws = new SimAws();
    const ecs = simAws.ecs();
    const { clusterArn: resourceArn } = await simEcsClusterFactory.make(
      {},
      simAws,
    );
    await ecs.tagResource(
      new TagResourceCommand({
        resourceArn,
        tags: Array.from({ length: 50 }, (_, index) => ({
          key: `k${String(index)}`,
          value: "1",
        })),
      }),
    );

    // When one it has is changed, and then another is added.
    await ecs.tagResource(
      new TagResourceCommand({ resourceArn, tags: [{ key: "k0" }] }),
    );
    const error = await assertThrowsErrorAsync(
      async () =>
        await ecs.tagResource(
          new TagResourceCommand({ resourceArn, tags: [{ key: "team" }] }),
        ),
    );

    // Then only the new one is refused.
    assertInstanceOf(error, SimEcsInvalidParameterException);
    assertStringIncludes(error.message, "at most 50 tags");
  });

  it.each([
    ["a bare name", "checkout", "is the ARN of"],
    [
      "something ECS does not tag",
      "arn:aws:ecs:us-east-1:888888888888:daemon/x",
      "is the ARN of",
    ],
    [
      "a service ARN without its cluster",
      "arn:aws:ecs:us-east-1:888888888888:service/checkout",
      "Long arn format",
    ],
  ])("refuses %s", async (_name, resourceArn, message) => {
    // Given simulated ECS.
    const simEcs = new SimAws().ecs();

    // When the tags of it are listed.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simEcs.listTagsForResource(
          new ListTagsForResourceCommand({ resourceArn }),
        ),
    );

    // Then the request is refused.
    assertInstanceOf(error, SimEcsInvalidParameterException);
    assertStringIncludes(error.message, message);
  });

  it("refuses a tag request with no tags", async () => {
    // Given a cluster.
    const simAws = new SimAws();
    const { clusterArn } = await simEcsClusterFactory.make({}, simAws);

    // When it is tagged without saying with what.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.ecs().tagResource({ input: { resourceArn: clusterArn } }),
    );

    // Then the request is refused.
    assertInstanceOf(error, SimEcsInvalidParameterException);
    assertStringIncludes(error.message, "tags");
  });

  it("refuses an untag request with no keys", async () => {
    // Given a cluster.
    const simAws = new SimAws();
    const { clusterArn } = await simEcsClusterFactory.make({}, simAws);
    assertNonNullable(clusterArn);

    // When it is untagged without saying of what.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws
          .ecs()
          .untagResource({ input: { resourceArn: clusterArn } }),
    );

    // Then the request is refused.
    assertInstanceOf(error, SimEcsInvalidParameterException);
    assertStringIncludes(error.message, "tagKeys");
  });

  it.each(["cluster", "definition", "service", "task"])(
    "finds no %s in another Region",
    async (kind) => {
      // Given one of each thing ECS tags.
      const simAws = new SimAws();
      const arns = new Map(Object.entries(await givenOneOfEach(simAws)));
      const resourceArn = arns
        .get(kind)
        ?.replace(simAws.defaultRegionName, "ap-south-1");

      // When the tags of the same thing elsewhere are listed.
      const error = await assertThrowsErrorAsync(
        async () =>
          await simAws
            .ecs()
            .listTagsForResource(
              new ListTagsForResourceCommand({ resourceArn }),
            ),
      );

      // Then it is not there.
      assertInstanceOf(error, SimEcsResourceNotFoundException);
      await simAws.backgroundTasksComplete();
    },
  );
});
