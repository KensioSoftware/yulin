/*
 * Reading a plan means reading records whose keys come from the document
 * rather than from this code, so the object-injection rule fires on every
 * lookup. The records are parsed JSON with no prototype of their own.
 */
// oxlint-disable security/detect-object-injection
import {
  attribute,
  properties,
  renamed,
  tags,
  type TerraformMappingContext,
} from "../sim-tf-attributes.js";
import type { TerraformMappedResource } from "../sim-tf-mapping.type.js";
import { jsonDocument } from "./sim-tf-map-sqs-redrive.js";

/**
 * A topic.
 *
 * The FIFO settings are carried for a FIFO topic only. A plan writes them on a
 * standard topic too, as defaults.
 */
export function snsTopic(
  context: TerraformMappingContext,
): TerraformMappedResource {
  const fifo = attribute(context, "fifo_topic");

  return {
    Type: "AWS::SNS::Topic",
    Properties: {
      ...renamed(context, { TopicName: "name", DisplayName: "display_name" }),
      ...properties({ Tags: tags(context) }),
      ...(fifo === true && {
        FifoTopic: true,
        ...renamed(context, {
          ContentBasedDeduplication: "content_based_deduplication",
          FifoThroughputScope: "fifo_throughput_scope",
        }),
      }),
    },
  };
}

/** A subscription, which Terraform declares apart from its topic as well. */
export function snsSubscription(
  context: TerraformMappingContext,
): TerraformMappedResource {
  const redrive = jsonDocument(context, "redrive_policy");
  const filter = jsonDocument(context, "filter_policy");

  return {
    Type: "AWS::SNS::Subscription",
    Properties: {
      ...renamed(context, {
        TopicArn: "topic_arn",
        Protocol: "protocol",
        Endpoint: "endpoint",
        RawMessageDelivery: "raw_message_delivery",
        FilterPolicyScope: "filter_policy_scope",
      }),
      ...properties({
        RedrivePolicy: redrive.value,
        FilterPolicy: filter.value,
      }),
    },
    lost: [...redrive.lost, ...filter.lost],
  };
}
