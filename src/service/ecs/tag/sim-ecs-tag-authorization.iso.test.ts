import {
  CreateServiceCommand,
  RunTaskCommand,
  StopTaskCommand,
  TagResourceCommand,
  UntagResourceCommand,
} from "@aws-sdk/client-ecs";
import {
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../aws/sim-aws.js";
import { simIamRoleWithPolicyFactory } from "../../iam/role/sim-iam-role-with-policy.factory.js";
import { simEcsClusterFactory } from "../cluster/sim-ecs-cluster.factory.js";
import type { SimEcsRequestOptions } from "../command/sim-ecs-request-options.js";
import { SimEcsAccessDeniedException } from "../error/sim-ecs.error.js";
import { simEcsRegisteredTaskDefinitionFactory } from "../task-definition/sim-ecs-registered-task-definition.factory.js";

describe("Authorizing with the tags of simulated ECS resources", () => {
  const orders = [{ key: "team", value: "orders" }];
  const billing = [{ key: "team", value: "billing" }];

  /**
   * Request options for a Role allowed these actions on this condition.
   */
  async function callerWith(
    simAws: SimAws,
    actions: string[],
    condition: Readonly<Record<string, Record<string, string>>>,
  ): Promise<SimEcsRequestOptions> {
    const role = await simIamRoleWithPolicyFactory.make(
      { actions, condition },
      simAws,
    );

    return { caller: { kind: "arn", arn: role.Arn } };
  }

  it("opens a task to a caller by the tag it carries", async () => {
    // Given two tasks for two teams, and a Role for one of the teams.
    const simAws = new SimAws();
    const ecs = simAws.ecs();
    await simEcsClusterFactory.make({}, simAws);
    await simEcsRegisteredTaskDefinitionFactory.make({}, simAws);
    const [ours, theirs] = await Promise.all(
      [orders, billing].map(async (tags) => {
        const run = await ecs.runTask(
          new RunTaskCommand({ taskDefinition: "checkout", tags }),
        );

        return run.tasks?.[0]?.taskArn;
      }),
    );
    const options = await callerWith(simAws, ["ecs:StopTask"], {
      StringEquals: { "aws:ResourceTag/team": "orders" },
    });

    // When it stops each of them.
    await ecs.stopTask(new StopTaskCommand({ task: ours }), options);
    const error = await assertThrowsErrorAsync(
      async () =>
        await ecs.stopTask(new StopTaskCommand({ task: theirs }), options),
    );

    // Then only its own team's task was open to it.
    assertInstanceOf(error, SimEcsAccessDeniedException);
    await simAws.backgroundTasksComplete();
  });

  it("needs ecs:TagResource to create a service with tags", async () => {
    // Given a Role allowed to create services and nothing about tags.
    const simAws = new SimAws();
    await simEcsClusterFactory.make({}, simAws);
    await simEcsRegisteredTaskDefinitionFactory.make({}, simAws);
    const options = await callerWith(simAws, ["ecs:CreateService"], {});

    // When it creates one carrying a tag.
    const error = await assertThrowsErrorAsync(
      async () =>
        await simAws.ecs().createService(
          new CreateServiceCommand({
            serviceName: "checkout",
            taskDefinition: "checkout",
            desiredCount: 0,
            tags: orders,
          }),
          options,
        ),
    );

    // Then the tag is what it was refused.
    assertInstanceOf(error, SimEcsAccessDeniedException);
    assertStringIncludes(error.message, "ecs:TagResource");
  });

  it("sees the tags a request adds and the keys it removes", async () => {
    // Given a Role that may only touch the team tag.
    const simAws = new SimAws();
    const ecs = simAws.ecs();
    const { clusterArn: resourceArn } = await simEcsClusterFactory.make(
      {},
      simAws,
    );
    const options = await callerWith(
      simAws,
      ["ecs:TagResource", "ecs:UntagResource"],
      { "ForAllValues:StringEquals": { "aws:TagKeys": "team" } },
    );

    // When it adds and removes that one, and then tries another.
    await ecs.tagResource(
      new TagResourceCommand({ resourceArn, tags: orders }),
      options,
    );
    await ecs.untagResource(
      new UntagResourceCommand({ resourceArn, tagKeys: ["team"] }),
      options,
    );
    const error = await assertThrowsErrorAsync(
      async () =>
        await ecs.untagResource(
          new UntagResourceCommand({ resourceArn, tagKeys: ["owner"] }),
          options,
        ),
    );

    // Then the other key is refused.
    assertInstanceOf(error, SimEcsAccessDeniedException);
    assertStringIncludes(error.message, "ecs:UntagResource");
  });
});
