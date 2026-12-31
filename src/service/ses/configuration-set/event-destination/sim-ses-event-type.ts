/**
 * The kinds of sending event a destination can ask for.
 */
export type SimSesEventType =
  | "SEND"
  | "REJECT"
  | "BOUNCE"
  | "COMPLAINT"
  | "DELIVERY"
  | "OPEN"
  | "CLICK"
  | "RENDERING_FAILURE"
  | "DELIVERY_DELAY"
  | "SUBSCRIPTION";

/**
 * What one event type is called in each of the places it is reported.
 */
export interface SimSesEventNames {
  /** The `eventType` of the event record. */
  readonly record: string;

  /** The detail type of the EventBridge event. */
  readonly detailType: string;

  /** The CloudWatch metric. */
  readonly metric: string;
}

const eventNames: Readonly<Record<SimSesEventType, SimSesEventNames>> = {
  SEND: { record: "Send", detailType: "Email Sent", metric: "Send" },
  REJECT: { record: "Reject", detailType: "Email Rejected", metric: "Reject" },
  BOUNCE: { record: "Bounce", detailType: "Email Bounced", metric: "Bounce" },
  COMPLAINT: {
    record: "Complaint",
    detailType: "Email Complaint Received",
    metric: "Complaint",
  },
  DELIVERY: {
    record: "Delivery",
    detailType: "Email Delivered",
    metric: "Delivery",
  },
  OPEN: { record: "Open", detailType: "Email Opened", metric: "Open" },
  CLICK: { record: "Click", detailType: "Email Clicked", metric: "Click" },
  RENDERING_FAILURE: {
    record: "Rendering Failure",
    detailType: "Email Rendering Failed",
    metric: "RenderingFailure",
  },
  DELIVERY_DELAY: {
    record: "DeliveryDelay",
    detailType: "Email Delivery Delayed",
    metric: "DeliveryDelay",
  },
  SUBSCRIPTION: {
    record: "Subscription",
    detailType: "Email Subscribed",
    metric: "Subscription",
  },
};

/**
 * Every event type SES publishes, in the order its API reference lists them.
 */
export const simSesEventTypes = Object.keys(
  eventNames,
) as readonly SimSesEventType[];

/**
 * What an event type is called where it is reported.
 */
export function simSesEventNames(type: SimSesEventType): SimSesEventNames {
  // oxlint-disable-next-line security/detect-object-injection -- a closed union
  return eventNames[type];
}

/**
 * Whether a string names an event type.
 */
export function isSimSesEventType(value: string): value is SimSesEventType {
  return Object.hasOwn(eventNames, value);
}
