/**
 * A simulated ECS task that runs a migration before its application.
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

const ran: string[] = [];

for (const containerName of ["app", "migrate"]) {
  ecs.bindContainer({
    family: "orders",
    containerName,
    run: () => {
      ran.push(containerName);
    },
  });
}

await ecs.registerTaskDefinition(
  new RegisterTaskDefinitionCommand({
    family: "orders",
    containerDefinitions: [
      {
        name: "app",
        image: "orders:1",
        dependsOn: [{ containerName: "migrate", condition: "SUCCESS" }],
      },
      { name: "migrate", image: "orders:1", essential: false },
    ],
  }),
);

await ecs.runTask(new RunTaskCommand({ taskDefinition: "orders" }));
await simAws.backgroundTasksComplete();

console.log(ran); // ["migrate", "app"]
