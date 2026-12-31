import type {
  SimCfnTemplateValue,
  SimCfnTemplateValueRecord,
} from "../../../cloudformation/template/value/sim-cfn-template-value.js";
import type {
  SimSesCloudWatchDimensionConfiguration,
  SimSesEventDestinationDefinition,
} from "../../command/event-destination/event-destination.command.js";
import {
  sesCfnBoolean,
  type SimCfnSesPropertyFailure,
  sesCfnString,
  sesCfnStringList,
} from "../sim-cfn-ses-property-scalars.js";

/**
 * Reads the `EventDestination` property of an
 * AWS::SES::ConfigurationSetEventDestination into the definition the v2 API
 * takes.
 *
 * The Resource type is older than the v2 API. It writes an event type as
 * `renderingFailure` where the API has `RENDERING_FAILURE`, and an ARN as
 * `TopicARN` where the API has `TopicArn`. The v2 spelling of an event type is
 * accepted as well, as it is by CloudFormation.
 *
 * https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-properties-ses-configurationseteventdestination-eventdestination.html
 */
export class SimCfnSesEventDestinationDefinition {
  readonly #properties: SimCfnTemplateValueRecord;
  readonly #fail: SimCfnSesPropertyFailure;

  constructor(
    properties: SimCfnTemplateValueRecord,
    fail: SimCfnSesPropertyFailure,
  ) {
    this.#properties = properties;
    this.#fail = fail;
  }

  get name(): string | undefined {
    return this.string(this.#properties, "Name");
  }

  definition(): SimSesEventDestinationDefinition {
    const eventBridge = this.group("EventBridgeDestination");
    const sns = this.group("SnsDestination");
    const firehose = this.group("KinesisFirehoseDestination");
    const cloudWatch = this.group("CloudWatchDestination");

    return {
      Enabled: sesCfnBoolean(
        this.#properties["Enabled"],
        "EventDestination.Enabled",
        this.#fail,
      ),
      MatchingEventTypes: sesCfnStringList(
        this.#properties["MatchingEventTypes"],
        "EventDestination.MatchingEventTypes",
        this.#fail,
      )?.map((type) => upperSnakeCase(type)),
      ...(sns && {
        SnsDestination: { TopicArn: this.string(sns, "TopicARN") },
      }),
      ...(eventBridge && {
        EventBridgeDestination: {
          EventBusArn: this.string(eventBridge, "EventBusArn"),
        },
      }),
      ...(firehose && {
        KinesisFirehoseDestination: {
          DeliveryStreamArn: this.string(firehose, "DeliveryStreamARN"),
          IamRoleArn: this.string(firehose, "IAMRoleARN"),
        },
      }),
      ...(cloudWatch && {
        CloudWatchDestination: {
          DimensionConfigurations: this.dimensions(cloudWatch),
        },
      }),
    };
  }

  private dimensions(
    cloudWatch: SimCfnTemplateValueRecord,
  ): readonly SimSesCloudWatchDimensionConfiguration[] {
    const configurations = cloudWatch["DimensionConfigurations"] ?? [];

    if (!Array.isArray(configurations)) {
      throw this.#fail("DimensionConfigurations must be a list");
    }

    return configurations.map((configuration) => {
      const dimension = sesCfnRecord(
        configuration,
        "DimensionConfigurations",
        this.#fail,
      );
      const source = this.string(dimension, "DimensionValueSource");

      return {
        DimensionName: this.string(dimension, "DimensionName"),
        DimensionValueSource:
          source === undefined ? undefined : upperSnakeCase(source),
        DefaultDimensionValue: this.string(dimension, "DefaultDimensionValue"),
      };
    });
  }

  private group(name: string): SimCfnTemplateValueRecord | undefined {
    const value = new Map(Object.entries(this.#properties)).get(name);

    return value === undefined
      ? undefined
      : sesCfnRecord(value, `EventDestination.${name}`, this.#fail);
  }

  private string(
    record: SimCfnTemplateValueRecord,
    name: string,
  ): string | undefined {
    return sesCfnString(
      new Map(Object.entries(record)).get(name),
      `EventDestination ${name}`,
      this.#fail,
    );
  }
}

/**
 * A property holding an object, refusing anything else.
 */
export function sesCfnRecord(
  value: SimCfnTemplateValue | undefined,
  path: string,
  fail: SimCfnSesPropertyFailure,
): SimCfnTemplateValueRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw fail(`${path} must be an object`);
  }

  return value;
}

/**
 * `renderingFailure` as `RENDERING_FAILURE`. A name already written that way is
 * left as it is.
 */
function upperSnakeCase(name: string): string {
  return name.replaceAll(/([a-z])([A-Z])/gu, "$1_$2").toUpperCase();
}
