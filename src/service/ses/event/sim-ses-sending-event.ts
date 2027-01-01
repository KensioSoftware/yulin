import type { SimSesEventType } from "../configuration-set/event-destination/sim-ses-event-type.js";

/**
 * One header of a message, in the shape SES reports headers in.
 */
export interface SimSesEventHeader {
  readonly name: string;
  readonly value: string;
}

/**
 * The headers an event record repeats under their own names.
 */
export interface SimSesEventCommonHeaders {
  readonly from: readonly string[];
  readonly replyTo?: readonly string[] | undefined;
  readonly to: readonly string[];
  readonly cc?: readonly string[] | undefined;
  readonly messageId: string;
  readonly subject?: string | undefined;
}

/**
 * The message tags of an event. SES reports the value of each one as a list.
 */
export type SimSesEventTags = Readonly<Record<string, readonly string[]>>;

/**
 * What an event record says about the message it is for.
 */
export interface SimSesEventMail {
  readonly timestamp: string;
  readonly source: string;
  readonly sourceArn: string;
  readonly sendingAccountId: string;
  readonly messageId: string;
  readonly destination: readonly string[];
  readonly headersTruncated: boolean;

  /** Absent from a rendering failure, along with the common headers. */
  readonly headers?: readonly SimSesEventHeader[] | undefined;
  readonly commonHeaders?: SimSesEventCommonHeaders | undefined;
  readonly tags: SimSesEventTags;
}

export interface SimSesDeliveryDetail {
  readonly timestamp: string;
  readonly processingTimeMillis: number;
  readonly recipients: readonly string[];
  readonly smtpResponse: string;
  readonly reportingMTA: string;
}

export interface SimSesBouncedRecipient {
  readonly emailAddress: string;
  readonly action?: string | undefined;
  readonly status?: string | undefined;
  readonly diagnosticCode?: string | undefined;
}

export interface SimSesBounceDetail {
  readonly bounceType: string;
  readonly bounceSubType: string;
  readonly bouncedRecipients: readonly SimSesBouncedRecipient[];
  readonly timestamp: string;
  readonly feedbackId: string;
  readonly reportingMTA: string;
}

export interface SimSesComplaintDetail {
  readonly complainedRecipients: readonly { readonly emailAddress: string }[];
  readonly timestamp: string;
  readonly feedbackId: string;
  readonly complaintSubType: string | null;
  readonly complaintFeedbackType?: string | undefined;
  readonly arrivalDate?: string | undefined;
}

export interface SimSesRenderingFailureDetail {
  readonly errorMessage: string;
  readonly templateName?: string | undefined;
}

/**
 * The part of an event record that says what happened.
 */
export type SimSesEventDetail =
  | { readonly send: Readonly<Record<string, never>> }
  | { readonly reject: { readonly reason: string } }
  | { readonly delivery: SimSesDeliveryDetail }
  | { readonly bounce: SimSesBounceDetail }
  | { readonly complaint: SimSesComplaintDetail }
  | { readonly failure: SimSesRenderingFailureDetail };

/**
 * One event record, as SNS, EventBridge and Firehose carry it.
 *
 * https://docs.aws.amazon.com/ses/latest/dg/event-publishing-retrieving-sns-contents.html
 */
export type SimSesEventRecord = {
  readonly eventType: string;
  readonly mail: SimSesEventMail;
} & SimSesEventDetail;

/**
 * One sending event on its way to the destinations that asked for it.
 */
export interface SimSesSendingEvent {
  readonly type: SimSesEventType;
  readonly configurationSetArn: string;
  readonly occurredAt: Date;
  readonly record: SimSesEventRecord;
}
