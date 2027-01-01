/**
 * Running a Lambda function when a simulated ECS task fails.
 */

import {
  CreateClusterCommand,
  RegisterTaskDefinitionCommand,
  RunTaskCommand,
} from "@aws-sdk/client-ecs";

import { SimAws } from "@kensio/yulin";

const simAws = new SimAws();
const ecs = simAws.ecs();

const failures: string[] = [];

const stack = await simAws.cloudFormation().deployTemplate({
  stackName: "alerts",
  template: {
    Resources: {
      AlertRole: {
        Type: "AWS::IAM::Role",
        Properties: {
          AssumeRolePolicyDocument: {
            Version: "2012-10-17",
            Statement: {
              Effect: "Allow",
              Principal: { Service: "lambda.amazonaws.com" },
              Action: "sts:AssumeRole",
            },
          },
        },
      },
      AlertFunction: {
        Type: "AWS::Lambda::Function",
        Properties: {
          Runtime: "nodejs22.x",
          Handler: "index.handler",
          Code: { ZipFile: "// bound below" },
          Role: { "Fn::GetAtt": ["AlertRole", "Arn"] },
        },
      },
      FailedTasks: {
        Type: "AWS::Events::Rule",
        Properties: {
          EventPattern: {
            source: ["aws.ecs"],
            "detail-type": ["ECS Task State Change"],
            detail: {
              lastStatus: ["STOPPED"],
              containers: { exitCode: [{ "anything-but": 0 }] },
            },
          },
          Targets: [
            { Id: "alert", Arn: { "Fn::GetAtt": ["AlertFunction", "Arn"] } },
          ],
        },
      },
      AllowRule: {
        Type: "AWS::Lambda::Permission",
        Properties: {
          Action: "lambda:InvokeFunction",
          FunctionName: { Ref: "AlertFunction" },
          Principal: "events.amazonaws.com",
          SourceArn: { "Fn::GetAtt": ["FailedTasks", "Arn"] },
        },
      },
    },
  },
  bindings: [
    {
      logicalId: "AlertFunction",
      handler: (event: { detail: { group: string } }): void => {
        failures.push(event.detail.group);
      },
    },
  ],
});

await stack.waitForDeployComplete();

await ecs.createCluster(new CreateClusterCommand({}));

ecs.bindContainer({
  family: "order-import",
  containerName: "app",
  run: () => {
    throw new Error("No orders to import");
  },
});

await ecs.registerTaskDefinition(
  new RegisterTaskDefinitionCommand({
    family: "order-import",
    containerDefinitions: [{ name: "app", image: "order-import:1" }],
  }),
);

await ecs.runTask(new RunTaskCommand({ taskDefinition: "order-import" }));
await simAws.backgroundTasksComplete();

console.log(failures); // ["family:order-import"]
