import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import { eventBusArnPrefix } from "../../../eventbridge/bus/sim-event-bus-arn.js";
import { defaultEventBusName } from "../../../eventbridge/bus/sim-event-bus-name.js";
import type { SimS3NotificationDestinationService } from "../../notification/destination/sim-s3-notification-destination.js";
import { SIM_S3_NOTIFICATION_EVENTS } from "./sim-s3-notification-event.js";
import { SimS3NotificationFilter } from "./sim-s3-notification-filter.js";
import { SimS3Notification } from "./sim-s3-notification.js";

/**
 * The EventBridge destination of a Bucket that has EventBridge turned on.
 *
 * Real S3 offers an on switch and no other setting. Every event about every
 * key goes to the default event bus of the Bucket's own Account and Region,
 * and an EventBridge rule does the choosing. The id is made up here for a
 * delivery failure to carry, because the configuration has nowhere to state
 * one.
 */
export class SimS3EventBridgeNotification extends SimS3Notification {
  /**
   * The kind of destination this configuration was declared for.
   */
  public readonly destinationService: SimS3NotificationDestinationService =
    "events";

  constructor(scope: SimAwsAccountRegionScope) {
    super({
      id: "EventBridgeConfiguration",
      destinationArn: eventBusArnPrefix(scope) + defaultEventBusName,
      events: SIM_S3_NOTIFICATION_EVENTS,
      concreteEvents: new Set(SIM_S3_NOTIFICATION_EVENTS),
      filter: new SimS3NotificationFilter(),
    });
  }
}
