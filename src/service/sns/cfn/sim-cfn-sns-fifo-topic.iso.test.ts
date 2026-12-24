import { ListTopicsCommand } from "@aws-sdk/client-sns";
import {
  assertArrayEmpty,
  assertNonNullable,
  assertStringMatches,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";
import { SimAws } from "../../aws/sim-aws.js";

describe("AWS::SNS::Topic FIFO topics", () => {
  it("deploys a FIFO topic, its queue and its dead-letter queue", async () => {
    // Given a template with an unnamed FIFO topic, as CDK synthesizes one, and
    // a FIFO queue subscribed to it.
    const simAws = new SimAws();
    const fifoQueue = {
      Type: "AWS::SQS::Queue",
      Properties: { FifoQueue: true },
    };

    // When it is deployed.
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "orders-stack",
      template: {
        Resources: {
          OrdersTopic: {
            Type: "AWS::SNS::Topic",
            Properties: { FifoTopic: true, ContentBasedDeduplication: true },
          },
          Fulfilment: fifoQueue,
          DeadLetters: fifoQueue,
          Subscription: {
            Type: "AWS::SNS::Subscription",
            Properties: {
              TopicArn: { Ref: "OrdersTopic" },
              Protocol: "sqs",
              Endpoint: { "Fn::GetAtt": ["Fulfilment", "Arn"] },
              RedrivePolicy: {
                deadLetterTargetArn: { "Fn::GetAtt": ["DeadLetters", "Arn"] },
              },
            },
          },
        },
      },
    });

    await stack.waitForDeployComplete();

    // Then nothing is skipped, and the generated topic name ends in .fifo.
    assertArrayEmpty(stack.skippedResources);

    const { Topics: topics = [] } = await simAws
      .sns()
      .listTopics(new ListTopicsCommand({}));
    const topicName = topics[0]?.TopicArn.split(":").pop() ?? "";
    const topic = simAws.sns().findTopic(topicName);

    assertStringMatches(topicName, /^orders-stack-OrdersTopic-.*\.fifo$/);
    assertTrue(topic?.attributes.fifo?.contentBasedDeduplication);
  });

  it("deploys a standard topic that states FifoTopic as false", async () => {
    // Given a template stating the default.
    const simAws = new SimAws();

    // When it is deployed.
    const stack = await simAws.cloudFormation().deployTemplate({
      stackName: "orders-stack",
      template: {
        Resources: {
          OrdersTopic: {
            Type: "AWS::SNS::Topic",
            Properties: { TopicName: "orders", FifoTopic: false },
          },
        },
      },
    });

    await stack.waitForDeployComplete();

    // Then the topic is there, as a standard one.
    const topic = simAws.sns().findTopic("orders");

    assertNonNullable(topic);
    assertUndefined(topic.attributes.fifo);
    assertArrayEmpty(stack.skippedResources);
  });
});
