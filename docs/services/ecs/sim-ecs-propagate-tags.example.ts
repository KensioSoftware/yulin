/**
 * Passing the tags of a simulated ECS service on to its tasks.
 */

import {
  CreateClusterCommand,
  CreateServiceCommand,
  DescribeTasksCommand,
  ListTasksCommand,
  RegisterTaskDefinitionCommand,
} from "@aws-sdk/client-ecs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ecs = simAws.ecs();

await ecs.createCluster(new CreateClusterCommand({}));
await ecs.registerTaskDefinition(
  new RegisterTaskDefinitionCommand({
    family: "checkout",
    containerDefinitions: [{ name: "app", image: "checkout:1" }],
  }),
);
await ecs.createService(
  new CreateServiceCommand({
    serviceName: "checkout",
    taskDefinition: "checkout",
    desiredCount: 1,
    propagateTags: "SERVICE",
    tags: [{ key: "team", value: "orders" }],
  }),
);

const { taskArns = [] } = await ecs.listTasks(
  new ListTasksCommand({ serviceName: "checkout" }),
);
const described = await ecs.describeTasks(
  new DescribeTasksCommand({ tasks: [...taskArns], include: ["TAGS"] }),
);

console.log(described.tasks?.[0]?.tags); // [{ key: "team", value: "orders" }]
