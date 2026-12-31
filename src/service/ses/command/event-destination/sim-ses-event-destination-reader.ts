import type { SimAwsAccountRegionScope } from "../../../aws/sim-aws-account-region-scope.js";
import type {
  SimSesEventDestinationSettings,
  SimSesEventTarget,
} from "../../configuration-set/event-destination/sim-ses-event-destination.js";
import {
  isSimSesEventType,
  simSesEventTypes,
} from "../../configuration-set/event-destination/sim-ses-event-type.js";
import {
  SimSesBadRequestException,
  SimSesUnsupportedOperationException,
} from "../../error/sim-ses.error.js";
import type {
  SimSesEventBridgeDestination,
  SimSesEventDestinationDefinition,
  SimSesFirehoseDestination,
  SimSesSnsDestination,
} from "./event-destination.command.js";
import { readSimSesCloudWatchDimensions } from "./sim-ses-cloudwatch-dimensions.js";

const namePattern = /^[\w-]{1,64}$/u;

/**
 * Read an event destination name, refusing one real SES would refuse.
 */
export function requiredSimSesEventDestinationName(
  name: string | undefined,
): string {
  if (name === undefined || !namePattern.test(name)) {
    throw new SimSesBadRequestException(
      `Invalid event destination name <${name ?? ""}>: only alphanumeric ` +
        `ASCII characters, '_', and '-' are allowed, up to 64 of them.`,
    );
  }

  return name;
}

/**
 * Reads the definition of an event destination, refusing one real SES would
 * refuse and the target that is not simulated.
 */
export class SimSesEventDestinationReader {
  readonly #accountRegionScope: SimAwsAccountRegionScope;

  constructor(accountRegionScope: SimAwsAccountRegionScope) {
    this.#accountRegionScope = accountRegionScope;
  }

  read(
    definition: SimSesEventDestinationDefinition | undefined,
  ): SimSesEventDestinationSettings {
    if (definition === undefined) {
      throw new SimSesBadRequestException(
        "1 validation error detected: Value at 'eventDestination' failed to " +
          "satisfy constraint: Member must not be null",
      );
    }

    const matchingEventTypes = (definition.MatchingEventTypes ?? []).map(
      (type) => {
        if (!isSimSesEventType(type)) {
          throw new SimSesBadRequestException(
            `1 validation error detected: Value '${type}' at ` +
              `'eventDestination.matchingEventTypes' failed to satisfy ` +
              `constraint: Member must satisfy enum value set: ` +
              `[${simSesEventTypes.join(", ")}]`,
          );
        }

        return type;
      },
    );

    if (matchingEventTypes.length === 0) {
      throw new SimSesBadRequestException(
        "An event destination must match at least one event type.",
      );
    }

    return {
      enabled: definition.Enabled ?? false,
      matchingEventTypes,
      target: this.target(definition),
    };
  }

  /**
   * The one place the destination publishes to.
   */
  private target(
    definition: SimSesEventDestinationDefinition,
  ): SimSesEventTarget {
    if (definition.PinpointDestination !== undefined) {
      throw new SimSesUnsupportedOperationException(
        "Amazon Pinpoint is not simulated. PinpointDestination is refused.",
      );
    }

    const {
      SnsDestination,
      EventBridgeDestination,
      KinesisFirehoseDestination,
      CloudWatchDestination,
    } = definition;
    const targets: readonly SimSesEventTarget[] = [
      ...(SnsDestination === undefined ? [] : [snsTarget(SnsDestination)]),
      ...(EventBridgeDestination === undefined
        ? []
        : [this.eventBridgeTarget(EventBridgeDestination)]),
      ...(KinesisFirehoseDestination === undefined
        ? []
        : [firehoseTarget(KinesisFirehoseDestination)]),
      ...(CloudWatchDestination === undefined
        ? []
        : [
            {
              kind: "cloudWatch" as const,
              dimensions: readSimSesCloudWatchDimensions(CloudWatchDestination),
            },
          ]),
    ];
    const [target] = targets;

    if (target === undefined || targets.length > 1) {
      throw new SimSesBadRequestException(
        "An event destination must have exactly one destination.",
      );
    }

    return target;
  }

  /**
   * SES publishes to the default bus of the account and region it sends from,
   * and to no other.
   */
  private eventBridgeTarget(
    destination: SimSesEventBridgeDestination,
  ): SimSesEventTarget {
    const { accountId, regionName } = this.#accountRegionScope;
    const defaultBusArn = `arn:aws:events:${regionName}:${accountId}:event-bus/default`;

    if (destination.EventBusArn !== defaultBusArn) {
      throw new SimSesBadRequestException(
        `Invalid event bus <${destination.EventBusArn ?? ""}>: only the ` +
          `default event bus is supported.`,
      );
    }

    return { kind: "eventBridge", eventBusArn: defaultBusArn };
  }
}

function snsTarget(destination: SimSesSnsDestination): SimSesEventTarget {
  const topicArn = destination.TopicArn ?? "";

  if (!/^arn:[^:]+:sns:[^:]+:\d{12}:[\w-]+$/u.test(topicArn)) {
    throw new SimSesBadRequestException(
      `Invalid SNS topic <${topicArn}>: a standard topic is required.`,
    );
  }

  return { kind: "sns", topicArn };
}

function firehoseTarget(
  destination: SimSesFirehoseDestination,
): SimSesEventTarget {
  const { DeliveryStreamArn, IamRoleArn } = destination;

  if (DeliveryStreamArn === undefined || IamRoleArn === undefined) {
    throw new SimSesBadRequestException(
      "A Firehose destination needs both DeliveryStreamArn and IamRoleArn.",
    );
  }

  return {
    kind: "firehose",
    deliveryStreamArn: DeliveryStreamArn,
    iamRoleArn: IamRoleArn,
  };
}
