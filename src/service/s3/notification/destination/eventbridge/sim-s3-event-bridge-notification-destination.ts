import { makeSimAwsAccountRootPrincipal } from "../../../../aws/caller/sim-aws-account-root-principal.js";
import type { SimAwsAccountId } from "../../../../aws/sim-aws-account.js";
import type { AwsRegionName } from "../../../../aws/sim-aws-region.js";
import type { SimAws } from "../../../../aws/sim-aws.js";
import { simS3EventBridgeEntry } from "../../event/sim-s3-event-bridge-entry.js";
import type {
  SimS3NotificationDeliveryRequest,
  SimS3NotificationDestination,
} from "../sim-s3-notification-destination.js";

interface SimS3EventBridgeNotificationDestinationProperties {
  readonly simAws: SimAws;
}

/**
 * The default event bus of a Bucket's Account and Region, as somewhere S3
 * sends Object events.
 *
 * EventBridge is looked up when an event is delivered. Reaching another
 * service while this one is being constructed is a cycle.
 */
export class SimS3EventBridgeNotificationDestination implements SimS3NotificationDestination {
  private readonly simAws: SimAws;

  constructor(properties: SimS3EventBridgeNotificationDestinationProperties) {
    this.simAws = properties.simAws;
  }

  /**
   * Accept the configuration.
   *
   * There is no policy to check. An AWS service puts its events on the default
   * bus of an Account without being granted anything.
   */
  validate(): void {
    // Every Account and Region has a default bus.
  }

  /**
   * Put the event on the bus.
   *
   * The Account root is named as the caller. A request naming none would be
   * attributed to whoever wrote the Object, and a function allowed to write to
   * a Bucket has no need of `events:PutEvents`.
   */
  async deliver(request: SimS3NotificationDeliveryRequest): Promise<void> {
    const accountId = request.bucketOwnerAccountId as SimAwsAccountId;

    await this.simAws
      .accountRegionScope(accountId, request.bucketRegionName as AwsRegionName)
      .eventBridge()
      .putEvents(
        { input: { Entries: [simS3EventBridgeEntry(request.event)] } },
        { caller: makeSimAwsAccountRootPrincipal(accountId) },
      );
  }
}
