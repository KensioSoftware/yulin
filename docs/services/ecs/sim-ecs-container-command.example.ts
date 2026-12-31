/**
 * Running a simulated ECS container with a command of its own.
 */

import {
  CreateClusterCommand,
  RegisterTaskDefinitionCommand,
  RunTaskCommand,
} from "@aws-sdk/client-ecs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ecs = simAws.ecs();

await ecs.createCluster(new CreateClusterCommand({}));

const jobs: string[] = [];

ecs.bindContainer({
  family: "orders-jobs",
  containerName: "app",
  run: ({ command }) => {
    jobs.push(command.join(" "));
  },
});

await ecs.registerTaskDefinition(
  new RegisterTaskDefinitionCommand({
    family: "orders-jobs",
    containerDefinitions: [
      { name: "app", image: "orders-jobs:1", command: ["report"] },
    ],
  }),
);

await ecs.runTask(
  new RunTaskCommand({
    taskDefinition: "orders-jobs",
    overrides: {
      containerOverrides: [{ name: "app", command: ["migrate", "--all"] }],
    },
  }),
);
await simAws.backgroundTasksComplete();

console.log(jobs); // ["migrate --all"]
