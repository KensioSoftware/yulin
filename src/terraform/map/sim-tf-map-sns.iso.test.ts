import { assertObjectEquals } from "@kensio/smartass";
import { describe, it } from "vitest";
import { terraformMappingContext as contextFor } from "../../../test/terraform/plan/terraform-mapping-context.js";
import { terraformPlanResourceFactory } from "../../../test/terraform/plan/terraform-plan.factory.js";
import { snsSubscription, snsTopic } from "./sim-tf-map-sns.js";

describe("mapping an SNS topic", () => {
  it("carries a FIFO topic, its deduplication and its tags", () => {
    // Given a FIFO topic carrying tags
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_sns_topic",
          name: "orders",
          values: {
            name: "orders.fifo",
            fifo_topic: true,
            content_based_deduplication: true,
            tags: { Application: "orders" },
          },
        }),
      ],
    });

    // When it is mapped
    // Then the topic is declared with all of them
    assertObjectEquals(snsTopic(context).Properties, {
      TopicName: "orders.fifo",
      FifoTopic: true,
      ContentBasedDeduplication: true,
      Tags: [{ Key: "Application", Value: "orders" }],
    });
  });

  it("leaves the FIFO defaults a plan writes off a standard topic", () => {
    // Given a standard topic, whose plan still carries the FIFO attributes
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_sns_topic",
          name: "orders",
          values: {
            name: "orders",
            fifo_topic: false,
            content_based_deduplication: false,
          },
        }),
      ],
    });

    // When it is mapped
    // Then only its name is declared
    assertObjectEquals(snsTopic(context).Properties, { TopicName: "orders" });
  });

  it("reads a subscription's redrive and filter policies out of their JSON", () => {
    // Given a subscription with both policies, which Terraform holds as text
    const deadLetterTargetArn = "arn:aws:sqs:us-east-1:888888888888:orders-dlq";
    const context = contextFor({
      resources: [
        terraformPlanResourceFactory.make({
          type: "aws_sns_topic_subscription",
          name: "fulfilment",
          values: {
            protocol: "sqs",
            redrive_policy: JSON.stringify({ deadLetterTargetArn }),
            filter_policy: JSON.stringify({ region: ["eu"] }),
          },
        }),
      ],
    });

    // When it is mapped
    // Then CloudFormation is given each policy as a document
    assertObjectEquals(snsSubscription(context).Properties, {
      Protocol: "sqs",
      RedrivePolicy: { deadLetterTargetArn },
      FilterPolicy: { region: ["eu"] },
    });
  });
});
