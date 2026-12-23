import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import { SimFirehoseS3Destination } from "../../destination/sim-firehose-s3-destination.js";
import {
  SimFirehoseConcurrentModificationException,
  SimFirehoseInvalidArgumentException,
} from "../../error/sim-firehose.error.js";
import {
  type SimFirehoseDeliveryStream,
  simFirehoseDestinationId,
} from "../../stream/sim-firehose-delivery-stream.js";
import type { SimFirehoseDeliveryStreamAccess } from "../sim-firehose-delivery-stream-access.js";
import type { SimFirehoseRequestOptions } from "../sim-firehose-request-options.js";
import {
  mergedSimFirehoseDestination,
  requireSimFirehoseS3Update,
} from "./sim-firehose-destination-update.js";
import type {
  SimUpdateDestinationCommand,
  SimUpdateDestinationCommandInput,
  SimUpdateDestinationCommandOutput,
} from "./destination.command.js";

interface SimFirehoseUpdateDestinationProperties {
  readonly access: SimFirehoseDeliveryStreamAccess;
  readonly accountRegionScope: SimAwsAccountRegionScope;
}

/**
 * Changes where a delivery stream delivers, and how.
 *
 * A request carries the fields to change, and the rest stay as they are. It
 * names the version of the delivery stream it was written against, and an
 * update moves the version on, so two updates written against one version
 * cannot both apply.
 *
 * Records already held are delivered under the new configuration.
 */
export class SimFirehoseUpdateDestination {
  readonly #properties: SimFirehoseUpdateDestinationProperties;

  constructor(properties: SimFirehoseUpdateDestinationProperties) {
    this.#properties = properties;
  }

  /**
   * Handle an UpdateDestination request.
   *
   * A Role the request names is one more the caller has to be allowed to pass.
   * So is the Role of a backup the request switches on, which nobody was asked
   * to pass while the backup was off.
   */
  handle(
    command: SimUpdateDestinationCommand,
    options?: SimFirehoseRequestOptions,
  ): SimUpdateDestinationCommandOutput {
    const { access, accountRegionScope } = this.#properties;
    const { input } = command;
    const deliveryStream = access.require(
      "firehose:UpdateDestination",
      input.DeliveryStreamName,
      options,
    );

    requireCurrent(deliveryStream, input);

    const update = requireSimFirehoseS3Update(input);
    const updated = new SimFirehoseS3Destination(
      mergedSimFirehoseDestination(deliveryStream.destination.input, update),
      accountRegionScope,
    );

    access.authorizePassRole(
      [
        update.RoleARN,
        update.S3BackupUpdate?.RoleARN,
        update.ProcessingConfiguration && updated.processing.transform?.roleArn,
        deliveryStream.destination.backup ? undefined : updated.backup?.roleArn,
      ],
      options,
    );
    deliveryStream.updateDestination(updated);

    return { $metadata: {} };
  }
}

/**
 * Refuse a request written against another version, or another destination.
 */
function requireCurrent(
  deliveryStream: SimFirehoseDeliveryStream,
  input: SimUpdateDestinationCommandInput,
): void {
  const { CurrentDeliveryStreamVersionId: version, DestinationId } = input;

  if (version === undefined || DestinationId !== simFirehoseDestinationId) {
    throw new SimFirehoseInvalidArgumentException(
      `UpdateDestination has to carry CurrentDeliveryStreamVersionId and ` +
        `the DestinationId ${simFirehoseDestinationId}, as ` +
        "DescribeDeliveryStream reports them",
    );
  }

  if (version !== deliveryStream.versionId) {
    throw new SimFirehoseConcurrentModificationException(
      `The delivery stream ${deliveryStream.name} is at version ` +
        `${deliveryStream.versionId}, and the request was written against ` +
        `version ${version}`,
    );
  }
}
