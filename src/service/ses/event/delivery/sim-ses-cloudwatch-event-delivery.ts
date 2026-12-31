import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import type {
  SimSesCloudWatchDimension,
  SimSesCloudWatchEventTarget,
} from "../../configuration-set/event-destination/sim-ses-event-destination.js";
import { simSesEventNames } from "../../configuration-set/event-destination/sim-ses-event-type.js";
import type { SimSesSendingEvent } from "../sim-ses-sending-event.js";

/**
 * What a dimension value may be written with. SES drops the metrics of an event
 * whose value has anything else in it.
 *
 * https://docs.aws.amazon.com/ses/latest/dg/event-publishing-add-event-destination-cloudwatch.html
 */
const dimensionValuePattern = /^[\w.@-]{1,255}$/u;

interface SimSesCloudWatchEventDeliveryProperties {
  readonly simAws: SimAws;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * Counts sending events as CloudWatch metrics in the `AWS/SES` namespace.
 *
 * Every dimension of the destination goes on the one metric, as it does on AWS.
 * A destination with two dimensions publishes nothing that can be read by
 * either of them alone.
 */
export class SimSesCloudWatchEventDelivery {
  readonly #simAws: SimAws;
  readonly #accountRegionScope: SimAwsAccountRegionScope;

  constructor(properties: SimSesCloudWatchEventDeliveryProperties) {
    this.#simAws = properties.simAws;
    this.#accountRegionScope = properties.accountRegionScope;
  }

  deliver(
    target: SimSesCloudWatchEventTarget,
    event: SimSesSendingEvent,
  ): void {
    const dimensions = target.dimensions.map((dimension) => ({
      Name: dimension.name,
      Value: dimensionValue(dimension, event),
    }));

    if (dimensions.some(({ Value }) => !dimensionValuePattern.test(Value))) {
      return;
    }

    const { accountId, regionName } = this.#accountRegionScope;

    this.#simAws
      .accountRegionScope(accountId, regionName)
      .cloudWatch()
      .serviceWriter()
      .publish([
        {
          namespace: "AWS/SES",
          metricName: simSesEventNames(event.type).metric,
          dimensions,
          value: 1,
          unit: "Count",
          timestamp: event.occurredAt.getTime(),
        },
      ]);
  }
}

/**
 * The value one dimension takes for an event, or its default where the message
 * carries none. Only a click carries a link tag, and no click is simulated.
 */
function dimensionValue(
  dimension: SimSesCloudWatchDimension,
  event: SimSesSendingEvent,
): string {
  const { mail } = event.record;

  if (dimension.valueSource === "MESSAGE_TAG") {
    return mail.tags[dimension.name]?.[0] ?? dimension.defaultValue;
  }

  if (dimension.valueSource === "EMAIL_HEADER") {
    const wanted = dimension.name.toLowerCase();
    const header = mail.headers?.find(
      ({ name }) => name.toLowerCase() === wanted,
    );

    return header?.value ?? dimension.defaultValue;
  }

  return dimension.defaultValue;
}
