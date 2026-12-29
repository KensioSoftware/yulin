import { FilterLogEventsCommand } from "@aws-sdk/client-cloudwatch-logs";
import { ListTargetsByRuleCommand } from "@aws-sdk/client-eventbridge";
import { ReceiveMessageCommand } from "@aws-sdk/client-sqs";
import { faker } from "@faker-js/faker/locale/en";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { putOrderEvent } from "../../../../test/eventbridge/order-rule.factory.js";
import { SimAws } from "../../aws/sim-aws.js";
import type { SimCfnDeployedStack } from "../../cloudformation/stack/sim-cfn-deployed-stack.type.js";
import type { SimCfnTemplateValueRecord } from "../../cloudformation/template/value/sim-cfn-template-value.js";

describe("EventBridge CloudFormation rule targets", () => {
  /** Deploy an `orders` rule with these targets, beside other Resources. */
  async function deployRule(
    simAws: SimAws,
    Targets: readonly SimCfnTemplateValueRecord[],
    others: SimCfnTemplateValueRecord = {},
  ): Promise<SimCfnDeployedStack> {
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "orders-stack",
      template: {
        Resources: {
          ...others,
          OrdersRule: {
            Type: "AWS::Events::Rule",
            Properties: {
              Name: "orders",
              EventPattern: { source: ["orders.service"] },
              RoleArn: "arn:aws:iam::888888888888:role/Unused",
              Targets: [...Targets],
            },
          },
        },
      },
    });

    await stack.waitForDeployComplete();

    return stack;
  }

  /** The properties of the rule the deployment left out. */
  function ignoredOnRule(stack: SimCfnDeployedStack): readonly string[] {
    return (stack.getResource("OrdersRule")?.ignoredProperties ?? []).map(
      ({ path }) => path,
    );
  }

  it("transforms an event for a log group the template creates", async () => {
    // Given what a CDK CloudWatchLogGroup target with a logEvent synthesizes.
    const simAws = new SimAws();
    const stack = await deployRule(
      simAws,
      [
        {
          Id: "log",
          Arn: {
            "Fn::Join": [
              "",
              [
                "arn:aws:logs:",
                { Ref: "AWS::Region" },
                ":",
                { Ref: "AWS::AccountId" },
                ":log-group:",
                { Ref: "OrdersLog" },
              ],
            ],
          },
          InputTransformer: {
            InputPathsMap: { time: "$.time", id: "$.detail.orderId" },
            InputTemplate: '{"timestamp": <time>, "message": <id>}',
          },
        },
      ],
      {
        OrdersLog: {
          Type: "AWS::Logs::LogGroup",
          Properties: { LogGroupName: "/aws/events/orders" },
        },
      },
    );

    // When an order is put.
    const orderId = faker.string.uuid();

    await putOrderEvent(simAws.eventBridge(), orderId);
    await simAws.backgroundTasksComplete();

    // Then the log group holds the order id, and only the rule's own role was
    // left out of the deployment.
    const { events = [] } = await simAws
      .logs()
      .filterLogEvents(
        new FilterLogEventsCommand({ logGroupName: "/aws/events/orders" }),
      );

    assertArrayLength(events, 1);
    assertIdentical(events[0].message, orderId);
    assertArrayEquals(ignoredOnRule(stack), ["RoleArn"]);
  });

  it("reaches a FIFO queue as the role the template gives the target", async () => {
    // Given a queue with no policy, a role that may send to it, and a target
    // carrying the role and a message group.
    const simAws = new SimAws();

    await deployRule(
      simAws,
      [
        {
          Id: "queue",
          Arn: { "Fn::GetAtt": ["OrdersQueue", "Arn"] },
          RoleArn: { "Fn::GetAtt": ["EventsRole", "Arn"] },
          InputPath: "$.detail",
          SqsParameters: { MessageGroupId: "orders" },
        },
      ],
      {
        OrdersQueue: {
          Type: "AWS::SQS::Queue",
          Properties: {
            QueueName: "orders.fifo",
            FifoQueue: true,
            ContentBasedDeduplication: true,
          },
        },
        EventsRole: {
          Type: "AWS::IAM::Role",
          Properties: {
            AssumeRolePolicyDocument: {
              Version: "2012-10-17",
              Statement: [
                {
                  Effect: "Allow",
                  Principal: { Service: "events.amazonaws.com" },
                  Action: "sts:AssumeRole",
                },
              ],
            },
            Policies: [
              {
                PolicyName: "Send",
                PolicyDocument: {
                  Version: "2012-10-17",
                  Statement: [
                    {
                      Effect: "Allow",
                      Action: "sqs:SendMessage",
                      Resource: "*",
                    },
                  ],
                },
              },
            ],
          },
        },
      },
    );

    // When an order is put.
    const orderId = faker.string.uuid();

    await putOrderEvent(simAws.eventBridge(), orderId);
    await simAws.backgroundTasksComplete();

    // Then the queue holds the detail.
    const { Messages = [] } = await simAws.sqs().receiveMessage(
      new ReceiveMessageCommand({
        QueueUrl:
          "https://sqs.us-east-1.amazonaws.com/888888888888/orders.fifo",
      }),
    );

    assertArrayEmpty(simAws.eventBridge().deliveryFailures);
    assertArrayLength(Messages, 1);
    assertStringIncludes(Messages[0].Body, orderId);
  });

  it("leaves out a target it cannot deliver to and keeps the others", async () => {
    // Given a rule sending to a CodeBuild project and to a queue that carries
    // a property for another service.
    const simAws = new SimAws();
    const stack = await deployRule(simAws, [
      {
        Id: "build",
        Arn: "arn:aws:codebuild:us-east-1:888888888888:project/orders",
        RoleArn: "arn:aws:iam::888888888888:role/Build",
      },
      {
        Id: "queue",
        Arn: "arn:aws:sqs:us-east-1:888888888888:orders",
        HttpParameters: { HeaderParameters: { a: "b" } },
      },
    ]);

    // Then the rule has the queue, and the deployment recorded the rest.
    const listed = await simAws
      .eventBridge()
      .listTargetsByRule(new ListTargetsByRuleCommand({ Rule: "orders" }));

    assertArrayEquals(
      (listed.Targets ?? []).map(({ Id }) => String(Id)),
      ["queue"],
    );
    assertArrayEquals(
      [...ignoredOnRule(stack)].toSorted((a, b) => a.localeCompare(b)),
      ["RoleArn", "Targets.build", "Targets.queue.HttpParameters"],
    );
  });

  it("runs an ECS target without the placement it cannot act on", async () => {
    // Given what a CDK EcsTask target synthesizes, with tags for its tasks.
    const simAws = new SimAws();
    const stack = await deployRule(simAws, [
      {
        Id: "task",
        Arn: "arn:aws:ecs:us-east-1:888888888888:cluster/orders",
        RoleArn: "arn:aws:iam::888888888888:role/EventsRole",
        EcsParameters: {
          TaskDefinitionArn: "nightly",
          LaunchType: "FARGATE",
          TagList: [{ Key: "team", Value: "orders" }],
        },
      },
    ]);

    // Then the target is there with its task definition, and the tags were
    // recorded as left out.
    const listed = await simAws
      .eventBridge()
      .listTargetsByRule(new ListTargetsByRuleCommand({ Rule: "orders" }));
    const [target] = listed.Targets ?? [];

    assertIdentical(target?.EcsParameters?.TaskDefinitionArn, "nightly");
    assertArrayEquals(
      [...ignoredOnRule(stack)].toSorted((a, b) => a.localeCompare(b)),
      ["RoleArn", "Targets.task.EcsParameters.TagList"],
    );
  });

  it("refuses a target written in a way CloudFormation would not take", async () => {
    // Given targets wrong in the type of one property, or missing what every
    // target has.
    const Arn = "arn:aws:sqs:us-east-1:888888888888:orders";
    const cases: readonly (readonly [SimCfnTemplateValueRecord, string])[] = [
      [{ Id: "t", Arn, InputPath: 3 }, "InputPath must be a string"],
      [{ Id: "t", Arn, SqsParameters: "g" }, "SqsParameters must be an object"],
      [{ Id: "t" }, "needs an Arn"],
      [{ Id: "t", Arn: "arn:aws:batch" }, "is not an ARN"],
      [{ Arn }, "needs an Id"],
    ];

    for (const [target, reason] of cases) {
      // oxlint-disable-next-line no-await-in-loop
      const error = await assertThrowsErrorAsync(async () =>
        deployRule(new SimAws(), [target]),
      );

      // Then the deployment fails naming the Resource and the reason.
      assertStringIncludes(error.message, "OrdersRule");
      assertStringIncludes(error.message, reason);
    }
  });
});
