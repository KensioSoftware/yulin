import {
  xmlDocument,
  xmlElement,
  xmlValue,
} from "../../../../util/xml/xml-writer.js";
import type { SimS3NotificationConfigurationOutput } from "../../command/get-bucket-notification-configuration/get-bucket-notification-configuration.command.js";
import type { SimS3NotificationFilterInput } from "../../command/put-bucket-notification-configuration/put-bucket-notification-configuration.command.js";

interface NotificationEntry {
  readonly Id?: string | undefined;
  readonly Events?: readonly string[] | undefined;
  readonly Filter?: SimS3NotificationFilterInput | undefined;
}

/**
 * Write an event notification configuration.
 *
 * The document calls a function a `CloudFunction`, and drops the `Arn` the SDK
 * puts on the end of each destination.
 */
export function notificationConfigurationXml(
  output: SimS3NotificationConfigurationOutput,
): string {
  const content = [
    ...(output.LambdaFunctionConfigurations ?? []).map((entry) =>
      destinationXml("CloudFunction", entry.LambdaFunctionArn, entry),
    ),
    ...(output.QueueConfigurations ?? []).map((entry) =>
      destinationXml("Queue", entry.QueueArn, entry),
    ),
    ...(output.TopicConfigurations ?? []).map((entry) =>
      destinationXml("Topic", entry.TopicArn, entry),
    ),
  ];

  if (output.EventBridgeConfiguration !== undefined) {
    content.push(xmlElement("EventBridgeConfiguration", ""));
  }

  return xmlDocument("NotificationConfiguration", content.join(""));
}

/**
 * Write one destination and what it wants to be told about.
 */
function destinationXml(
  kind: string,
  arn: string | undefined,
  entry: NotificationEntry,
): string {
  const events = (entry.Events ?? []).map((event) => xmlValue("Event", event));

  return xmlElement(
    `${kind}Configuration`,
    xmlValue("Id", entry.Id) +
      xmlValue(kind, arn) +
      events.join("") +
      filterXml(entry.Filter),
  );
}

/**
 * Write the key filter of one destination, or nothing for one without.
 */
function filterXml(filter: SimS3NotificationFilterInput | undefined): string {
  if (filter === undefined) {
    return "";
  }

  const rules = (filter.Key?.FilterRules ?? []).map((rule) =>
    xmlElement(
      "FilterRule",
      xmlValue("Name", rule.Name) + xmlValue("Value", rule.Value),
    ),
  );

  return xmlElement("Filter", xmlElement("S3Key", rules.join("")));
}
