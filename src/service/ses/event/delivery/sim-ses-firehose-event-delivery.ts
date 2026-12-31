import type { SimAwsCaller } from "../../../aws/caller/sim-aws-caller.js";
import { parseSimArn, type SimArnComponents } from "../../../aws/arn.js";
import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import type { SimAws } from "../../../aws/sim-aws.js";
import { SimIamAccessDenied } from "../../../iam/error/sim-iam.error.js";
import {
  assumeSimServiceRole,
  type SimServiceRoleRefusals,
} from "../../../sts/service-role/sim-service-role.js";
import { simServiceRoleTarget } from "../../../sts/service-role/sim-service-role-target.js";
import type { SimSesFirehoseEventTarget } from "../../configuration-set/event-destination/sim-ses-event-destination.js";
import {
  SimSesEventDeliveryError,
  SimSesEventNotPermittedError,
} from "../../error/sim-ses-event-delivery.error.js";
import type { SimSesSendingEvent } from "../sim-ses-sending-event.js";
import { simSesServicePrincipal } from "./sim-ses-event-service-principal.js";

const refusals: SimServiceRoleRefusals = {
  missingRole: (target) =>
    new SimSesEventDeliveryError(
      `${target.roleArn} is not a simulated IAM role, and SES could not ` +
        `assume it to reach the delivery stream.`,
    ),
  untrustedRole: (target, servicePrincipal) =>
    new SimSesEventNotPermittedError(
      `SES could not assume ${target.roleArn}. Its trust policy does not ` +
        `allow ${servicePrincipal} to.`,
    ),
};

/**
 * The parts of a delivery stream ARN. One naming anything else has none.
 */
function deliveryStream(value: string): SimArnComponents | undefined {
  const arn = parseSimArn(value);

  return arn?.service === "firehose" && arn.resourceType === "deliverystream"
    ? arn
    : undefined;
}

interface SimSesFirehoseEventDeliveryProperties {
  readonly simAws: SimAws;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * Puts sending events on a Firehose delivery stream, as the role the event
 * destination names. Each event is a record of its own, on a line of its own.
 */
export class SimSesFirehoseEventDelivery {
  readonly #simAws: SimAws;
  readonly #accountRegionScope: SimAwsAccountRegionScope;

  constructor(properties: SimSesFirehoseEventDeliveryProperties) {
    this.#simAws = properties.simAws;
    this.#accountRegionScope = properties.accountRegionScope;
  }

  async deliver(
    target: SimSesFirehoseEventTarget,
    event: SimSesSendingEvent,
  ): Promise<void> {
    const { deliveryStreamArn } = target;
    const arn = deliveryStream(deliveryStreamArn);
    const firehose =
      arn &&
      this.#simAws.accountRegionScope(arn.accountId, arn.region).firehose();

    if (
      arn === undefined ||
      firehose?.findDeliveryStream(arn.resourceId) === undefined
    ) {
      throw new SimSesEventDeliveryError(
        `${deliveryStreamArn} is not a simulated Firehose delivery stream.`,
      );
    }

    const caller = await this.assumedRole(target.iamRoleArn, event);

    try {
      await firehose.putRecordBatch(
        {
          input: {
            DeliveryStreamName: arn.resourceId,
            Records: [
              {
                Data: new TextEncoder().encode(
                  `${JSON.stringify(event.record)}\n`,
                ),
              },
            ],
          },
        },
        { caller },
      );
    } catch (error) {
      if (error instanceof SimIamAccessDenied) {
        throw new SimSesEventNotPermittedError(error.message);
      }

      throw error;
    }
  }

  private async assumedRole(
    roleArn: string,
    event: SimSesSendingEvent,
  ): Promise<SimAwsCaller> {
    const target = simServiceRoleTarget(roleArn);
    const { accountId, regionName } = this.#accountRegionScope;

    return await assumeSimServiceRole({
      target,
      sessionName: "ses",
      scope: this.#simAws.accountRegionScope(target.accountId, regionName),
      source: { arn: event.configurationSetArn, accountId },
      servicePrincipal: simSesServicePrincipal,
      refusals,
    });
  }
}
