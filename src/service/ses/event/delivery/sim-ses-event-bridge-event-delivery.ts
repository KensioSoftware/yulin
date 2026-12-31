import { makeSimAwsAccountRootPrincipal } from "../../../aws/caller/sim-aws-account-root-principal.js";
import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { simSesEventNames } from "../../configuration-set/event-destination/sim-ses-event-type.js";
import type { SimSesSendingEvent } from "../sim-ses-sending-event.js";

interface SimSesEventBridgeEventDeliveryProperties {
  readonly simAws: SimAws;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * Puts sending events on the default event bus of the Account and Region the
 * message was sent from.
 *
 * An AWS service needs no permission to put its own events there.
 *
 * https://docs.aws.amazon.com/ses/latest/dg/monitoring-eventbridge.html
 */
export class SimSesEventBridgeEventDelivery {
  readonly #simAws: SimAws;
  readonly #accountRegionScope: SimAwsAccountRegionScope;

  constructor(properties: SimSesEventBridgeEventDeliveryProperties) {
    this.#simAws = properties.simAws;
    this.#accountRegionScope = properties.accountRegionScope;
  }

  async deliver(event: SimSesSendingEvent): Promise<void> {
    const { accountId, regionName } = this.#accountRegionScope;

    await this.#simAws
      .accountRegionScope(accountId, regionName)
      .eventBridge()
      .putEvents(
        {
          input: {
            Entries: [
              {
                Source: "aws.ses",
                DetailType: simSesEventNames(event.type).detailType,
                Time: event.occurredAt,
                Resources: [event.record.mail.sourceArn],
                Detail: JSON.stringify(event.record),
              },
            ],
          },
        },
        { caller: makeSimAwsAccountRootPrincipal(accountId) },
      );
  }
}
