import {
  xmlChild,
  xmlChildren,
  xmlText,
  parseXmlDocument,
  type XmlElement,
} from "../../../../util/xml/xml-document.js";

/**
 * Read an event notification configuration.
 *
 * The document and the SDK name the same things differently. A function is a
 * `CloudFunction` in the document, and each ARN element drops the `Arn`.
 */
export function readSimS3NotificationConfiguration(body: string): object {
  const root = parseXmlDocument(body);

  return {
    ...destinations(root, {
      element: "CloudFunctionConfiguration",
      arnElement: "CloudFunction",
      member: "LambdaFunctionConfigurations",
      arnMember: "LambdaFunctionArn",
    }),
    ...destinations(root, {
      element: "QueueConfiguration",
      arnElement: "Queue",
      member: "QueueConfigurations",
      arnMember: "QueueArn",
    }),
    ...destinations(root, {
      element: "TopicConfiguration",
      arnElement: "Topic",
      member: "TopicConfigurations",
      arnMember: "TopicArn",
    }),
    ...defined(
      "EventBridgeConfiguration",
      xmlChild(root, "EventBridgeConfiguration") === undefined ? undefined : {},
    ),
  };
}

/**
 * What one destination kind is called in the document and in the SDK.
 */
interface DestinationNames {
  readonly element: string;
  readonly arnElement: string;
  readonly member: string;
  readonly arnMember: string;
}

/**
 * Read every notification configuration of one destination kind.
 */
function destinations(
  root: XmlElement | undefined,
  names: DestinationNames,
): Record<string, object[]> {
  const configurations = xmlChildren(root, names.element).map(
    (configuration) => ({
      ...defined("Id", xmlText(configuration, "Id")),
      ...defined(names.arnMember, xmlText(configuration, names.arnElement)),
      Events: xmlChildren(configuration, "Event").map((event) =>
        event.text.trim(),
      ),
      ...defined("Filter", readNotificationFilter(configuration)),
    }),
  );

  return configurations.length === 0 ? {} : { [names.member]: configurations };
}

/**
 * Read the key filter a notification configuration states, if it has one.
 */
function readNotificationFilter(configuration: XmlElement): object | undefined {
  const key = xmlChild(xmlChild(configuration, "Filter"), "S3Key");
  if (key === undefined) {
    return undefined;
  }

  return {
    Key: {
      FilterRules: xmlChildren(key, "FilterRule").map((rule) => ({
        ...defined("Name", xmlText(rule, "Name")),
        ...defined("Value", xmlText(rule, "Value")),
      })),
    },
  };
}

/**
 * Include a member only when the document stated it.
 */
function defined<T>(name: string, value: T | undefined): Record<string, T> {
  return value === undefined ? {} : { [name]: value };
}
