export { SimSesV2 } from "./sim-ses-v2.js";
export type { SimSesV2Properties } from "./sim-ses-commands.js";
export type { SimSesRequestOptions } from "./command/sim-ses-request-options.js";
export type {
  SimSesServiceSendRequest,
  SimSesServiceSendResult,
} from "./command/send/sim-ses-service-send.js";
export {
  SimSesIdentity,
  type SimSesDkimStatus,
  type SimSesVerificationStatus,
} from "./identity/sim-ses-identity.js";
export {
  defaultSimSesIdentitySettings,
  type SimSesDkimSettings,
  type SimSesDkimSigningOrigin,
  type SimSesIdentitySettings,
  type SimSesIdentityTag,
  type SimSesMailFromBehaviour,
  type SimSesMailFromSettings,
} from "./identity/sim-ses-identity-settings.js";
export { SimSesIdentityStore } from "./identity/sim-ses-identity-store.js";
export {
  requiredSimSesIdentityName,
  simSesIdentityDomain,
  simSesIdentityKey,
  type SimSesIdentityType,
  simSesIdentityType,
} from "./identity/sim-ses-identity-name.js";
export {
  simSesArnPrefix,
  simSesConfigurationSetArn,
  simSesIdentityArn,
} from "./sim-ses-arn.js";
export {
  SimSesConfigurationSet,
  type SimSesConfigurationSetDeliveryOptions,
  type SimSesConfigurationSetOptions,
  type SimSesConfigurationSetReputationOptions,
  type SimSesSuppressedReason,
} from "./configuration-set/sim-ses-configuration-set.js";
export { SimSesConfigurationSetStore } from "./configuration-set/sim-ses-configuration-set-store.js";
export type { SimSesRenderingFailure } from "./email/sim-ses-rendering-failures.js";
export {
  SimSesSentEmail,
  type SimSesSentEmailAttachment,
  type SimSesSentEmailBody,
  type SimSesSentEmailDestination,
  type SimSesSuppressedRecipient,
} from "./email/sim-ses-sent-email.js";
export { SimSesSentEmailStore } from "./email/sim-ses-sent-email-store.js";
export {
  type SimSesFeedback,
  SimSesFeedbackRecorder,
} from "./feedback/sim-ses-feedback-recorder.js";
export {
  requiredSimSesFromAddress,
  simSesBareAddress,
} from "./email/sim-ses-address.js";
export { SimSesSuppressedDestination } from "./suppression/sim-ses-suppressed-destination.js";
export { SimSesSuppressionList } from "./suppression/sim-ses-suppression-list.js";
export {
  requiredSimSesSuppressionReason,
  type SimSesSuppressionReason,
} from "./suppression/sim-ses-suppression-reason.js";
export {
  SimSesAccount,
  type SimSesAccountContactDetails,
  type SimSesSendQuota,
} from "./account/sim-ses-account.js";
export {
  SimSesAlreadyExistsException,
  SimSesBadRequestException,
  SimSesError,
  SimSesFeedbackError,
  type SimSesErrorMetadata,
  SimSesLimitExceededException,
  SimSesMessageRejected,
  SimSesNotFoundException,
  SimSesSendingPausedException,
  SimSesUnsupportedOperationException,
} from "./error/sim-ses.error.js";
export {
  SimSesEventDeliveryError,
  SimSesEventNotPermittedError,
} from "./error/sim-ses-event-delivery.error.js";
export {
  type SimSesCloudWatchDimension,
  type SimSesDimensionValueSource,
  SimSesEventDestination,
  type SimSesEventDestinationSettings,
  type SimSesEventTarget,
} from "./configuration-set/event-destination/sim-ses-event-destination.js";
export type { SimSesEventType } from "./configuration-set/event-destination/sim-ses-event-type.js";
export type { SimSesEventFailure } from "./event/sim-ses-event-failures.js";
export type { SimSesEventDeliveries } from "./event/delivery/sim-ses-event-deliveries.js";
export type { SimSesSendingEvent } from "./event/sim-ses-sending-event.js";
export type { SimSesBounceType } from "./event/sim-ses-message-outcomes.js";
export type {
  SimSesMessageHeader,
  SimSesMessageTag,
} from "./email/sim-ses-message-parts.js";
