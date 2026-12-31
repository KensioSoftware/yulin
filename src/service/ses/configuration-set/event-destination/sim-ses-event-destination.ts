import type { SimSesEventType } from "./sim-ses-event-type.js";

/**
 * Where a CloudWatch destination reads the value of a dimension from.
 */
export type SimSesDimensionValueSource =
  | "MESSAGE_TAG"
  | "EMAIL_HEADER"
  | "LINK_TAG";

/**
 * One dimension a CloudWatch destination publishes its metrics under.
 */
export interface SimSesCloudWatchDimension {
  readonly name: string;
  readonly valueSource: SimSesDimensionValueSource;

  /** The value used for a message that does not carry one. */
  readonly defaultValue: string;
}

export interface SimSesSnsEventTarget {
  readonly kind: "sns";
  readonly topicArn: string;
}

export interface SimSesEventBridgeEventTarget {
  readonly kind: "eventBridge";
  readonly eventBusArn: string;
}

export interface SimSesFirehoseEventTarget {
  readonly kind: "firehose";
  readonly deliveryStreamArn: string;
  readonly iamRoleArn: string;
}

export interface SimSesCloudWatchEventTarget {
  readonly kind: "cloudWatch";
  readonly dimensions: readonly SimSesCloudWatchDimension[];
}

/**
 * The one service an event destination publishes to.
 */
export type SimSesEventTarget =
  | SimSesSnsEventTarget
  | SimSesEventBridgeEventTarget
  | SimSesFirehoseEventTarget
  | SimSesCloudWatchEventTarget;

/**
 * What an event destination is created or updated with.
 */
export interface SimSesEventDestinationSettings {
  readonly enabled: boolean;
  readonly matchingEventTypes: readonly SimSesEventType[];
  readonly target: SimSesEventTarget;
}

interface SimSesEventDestinationProperties {
  readonly configurationSetName: string;
  readonly name: string;
  readonly settings: SimSesEventDestinationSettings;
}

/**
 * One place a configuration set publishes the sending events of its messages.
 */
export class SimSesEventDestination {
  public readonly configurationSetName: string;
  public readonly name: string;
  readonly #settings: SimSesEventDestinationSettings;

  constructor(properties: SimSesEventDestinationProperties) {
    this.configurationSetName = properties.configurationSetName;
    this.name = properties.name;
    this.#settings = properties.settings;
  }

  get enabled(): boolean {
    return this.#settings.enabled;
  }

  get matchingEventTypes(): readonly SimSesEventType[] {
    return [...this.#settings.matchingEventTypes];
  }

  get target(): SimSesEventTarget {
    return this.#settings.target;
  }

  /**
   * Whether an event of this type is published here.
   *
   * A destination that is turned off publishes nothing, and what happens while
   * it is off is not published later.
   */
  wants(type: SimSesEventType): boolean {
    return this.enabled && this.matchingEventTypes.includes(type);
  }
}
