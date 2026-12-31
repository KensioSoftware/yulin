import type { BackgroundScheduler } from "../../../util/background/background.js";
import type { SimAwsAccountRegionScope } from "../../aws/sim-aws-account-region-scope.js";
import type { SimSesConfigurationSetStore } from "../configuration-set/sim-ses-configuration-set-store.js";
import type { SimSesConfigurationSet } from "../configuration-set/sim-ses-configuration-set.js";
import type { SimSesEventDestination } from "../configuration-set/event-destination/sim-ses-event-destination.js";
import {
  simSesEventNames,
  type SimSesEventType,
} from "../configuration-set/event-destination/sim-ses-event-type.js";
import { simSesBareAddress } from "../email/sim-ses-address.js";
import type { SimSesSentEmail } from "../email/sim-ses-sent-email.js";
import type { SimSesIdentityStore } from "../identity/sim-ses-identity-store.js";
import { simSesIdentityArn } from "../sim-ses-arn.js";
import type { SimSesEventDeliveries } from "./delivery/sim-ses-event-deliveries.js";
import type { SimSesEventFailures } from "./sim-ses-event-failures.js";
import {
  simSesEventCommonHeaders,
  simSesEventHeaders,
} from "./sim-ses-event-headers.js";
import { simSesEventTags } from "./sim-ses-event-tags.js";
import type {
  SimSesEventDetail,
  SimSesEventMail,
  SimSesSendingEvent,
} from "./sim-ses-sending-event.js";

interface SimSesEventPublisherProperties {
  readonly accountRegionScope: SimAwsAccountRegionScope;
  readonly identities: SimSesIdentityStore;
  readonly configurationSets: SimSesConfigurationSetStore;
  readonly deliveries: SimSesEventDeliveries;
  readonly failures: SimSesEventFailures;
  readonly background: BackgroundScheduler;
}

/**
 * Publishes what happens to a message to the event destinations of the
 * configuration set it went through.
 *
 * Which destinations want an event is decided when it happens. Reaching them is
 * background work, and one that cannot be reached is recorded as a failure.
 * Nothing about it reaches the caller that sent the message.
 */
export class SimSesEventPublisher {
  readonly #properties: SimSesEventPublisherProperties;

  constructor(properties: SimSesEventPublisherProperties) {
    this.#properties = properties;
  }

  publish(
    type: SimSesEventType,
    email: SimSesSentEmail,
    detail: SimSesEventDetail,
  ): void {
    if (email.configurationSetName === undefined) {
      return;
    }

    const configurationSet = this.#properties.configurationSets.find(
      email.configurationSetName,
    );
    const destinations = configurationSet?.eventDestinations.wanting(type);

    if (configurationSet === undefined || destinations === undefined) {
      return;
    }

    const event = this.event(type, configurationSet, email, detail);

    for (const destination of destinations) {
      this.schedule(destination, event);
    }
  }

  private schedule(
    destination: SimSesEventDestination,
    event: SimSesSendingEvent,
  ): void {
    const { background, deliveries, failures } = this.#properties;

    background.schedule(async () => {
      try {
        await deliveries.deliver(destination.target, event);
      } catch (error) {
        failures.record(
          {
            configurationSetName: destination.configurationSetName,
            eventDestinationName: destination.name,
            eventType: event.type,
            messageId: event.record.mail.messageId,
          },
          error,
        );
      }
    });
  }

  private event(
    type: SimSesEventType,
    configurationSet: SimSesConfigurationSet,
    email: SimSesSentEmail,
    detail: SimSesEventDetail,
  ): SimSesSendingEvent {
    return {
      type,
      configurationSetArn: configurationSet.arn,
      occurredAt: this.#properties.background.now(),
      record: {
        eventType: simSesEventNames(type).record,
        ...detail,
        mail: this.mail(type, email),
      },
    };
  }

  private mail(type: SimSesEventType, email: SimSesSentEmail): SimSesEventMail {
    const { accountRegionScope, identities } = this.#properties;
    const identity = identities.covering(
      simSesBareAddress(email.fromEmailAddress),
    );
    return {
      timestamp: email.sentDate.toISOString(),
      source: email.fromEmailAddress,
      sourceArn: simSesIdentityArn(accountRegionScope, identity),
      sendingAccountId: accountRegionScope.accountId,
      messageId: email.messageId,
      destination: email.recipients,
      headersTruncated: false,
      ...reportedHeaders(type, email),
      tags: simSesEventTags(email),
    };
  }
}

/**
 * The headers an event reports. The example of a rendering failure in the SES
 * guide has none.
 */
function reportedHeaders(
  type: SimSesEventType,
  email: SimSesSentEmail,
): Pick<SimSesEventMail, "headers" | "commonHeaders"> {
  if (type === "RENDERING_FAILURE") {
    return {};
  }

  const subject = reportedSubject(type, email);

  return {
    headers: simSesEventHeaders(email, subject),
    commonHeaders: simSesEventCommonHeaders(email, subject),
  };
}

/**
 * The subject an event reports, which a templated message does not have until
 * SES has rendered it. Its Send event is published before that.
 */
function reportedSubject(
  type: SimSesEventType,
  email: SimSesSentEmail,
): string | undefined {
  return type === "SEND" && email.templateData !== undefined
    ? undefined
    : email.subject;
}
