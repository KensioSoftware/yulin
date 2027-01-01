import {
  DescribeServicesCommand,
  DescribeTasksCommand,
  ListServicesCommand,
  ListTasksCommand,
  RunTaskCommand,
  StopTaskCommand,
  UpdateServiceCommand,
} from "@aws-sdk/client-ecs";
import {
  assertInstanceOf,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../../aws/sim-aws.js";
import { simIamRoleWithPolicyFactory } from "../../../iam/role/sim-iam-role-with-policy.factory.js";
import { simEcsClusterFactory } from "../../cluster/sim-ecs-cluster.factory.js";
import { SimEcsAccessDeniedException } from "../../error/sim-ecs.error.js";
import { simEcsServiceFactory } from "../../service/sim-ecs-service.factory.js";
import type { SimEcs } from "../../sim-ecs.js";
import { simEcsRegisteredTaskDefinitionFactory } from "../../task-definition/sim-ecs-registered-task-definition.factory.js";
import type { SimEcsRequestOptions } from "../sim-ecs-request-options.js";

describe("Scoping a policy to one cluster with ecs:cluster", () => {
  type Request = (
    ecs: SimEcs,
    cluster: string,
    options: SimEcsRequestOptions,
  ) => Promise<unknown>;

  it.each<[string, Request]>([
    [
      "ecs:RunTask",
      async (ecs, cluster, options) =>
        await ecs.runTask(
          new RunTaskCommand({ cluster, taskDefinition: "checkout" }),
          options,
        ),
    ],
    [
      "ecs:ListTasks",
      async (ecs, cluster, options) =>
        await ecs.listTasks(new ListTasksCommand({ cluster }), options),
    ],
    [
      "ecs:ListServices",
      async (ecs, cluster, options) =>
        await ecs.listServices(new ListServicesCommand({ cluster }), options),
    ],
    [
      "ecs:DescribeTasks",
      async (ecs, cluster, options) =>
        await ecs.describeTasks(
          new DescribeTasksCommand({ cluster, tasks: ["0123"] }),
          options,
        ),
    ],
    [
      "ecs:DescribeServices",
      async (ecs, cluster, options) =>
        await ecs.describeServices(
          new DescribeServicesCommand({ cluster, services: ["checkout"] }),
          options,
        ),
    ],
    [
      "ecs:UpdateService",
      async (ecs, cluster, options) =>
        await ecs.updateService(
          new UpdateServiceCommand({
            cluster,
            service: "checkout",
            desiredCount: 0,
          }),
          options,
        ),
    ],
    [
      "ecs:StopTask",
      async (ecs, cluster, options) => {
        const listed = await ecs.listTasks(new ListTasksCommand({ cluster }));

        return await ecs.stopTask(
          new StopTaskCommand({ cluster, task: listed.taskArns?.[0] }),
          options,
        );
      },
    ],
  ])("allows %s in that cluster alone", async (action, request) => {
    // Given the same service in two clusters, and a Role whose policy names
    // one of the clusters.
    const simAws = new SimAws();
    await simEcsRegisteredTaskDefinitionFactory.make({}, simAws);

    for (const clusterName of ["orders", "billing"]) {
      // oxlint-disable-next-line no-await-in-loop -- one after another is enough
      await simEcsClusterFactory.make({ clusterName }, simAws);
      // oxlint-disable-next-line no-await-in-loop
      await simEcsServiceFactory.make({ clusterName }, simAws);
    }

    const role = await simIamRoleWithPolicyFactory.make(
      {
        actions: [action],
        condition: {
          ArnEquals: {
            "ecs:cluster": simAws.ecs().cluster("orders").clusterArn,
          },
        },
      },
      simAws,
    );
    const options = { caller: { kind: "arn", arn: role.Arn } } as const;

    // When it makes the request in each cluster.
    await request(simAws.ecs(), "orders", options);
    const error = await assertThrowsErrorAsync(
      async () => await request(simAws.ecs(), "billing", options),
    );

    // Then only the cluster the policy names is open to it.
    assertInstanceOf(error, SimEcsAccessDeniedException);
    assertStringIncludes(error.message, action);
    await simAws.backgroundTasksComplete();
  });
});
