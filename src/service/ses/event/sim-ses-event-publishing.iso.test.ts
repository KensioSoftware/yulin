import {
  SendEmailCommand,
  PutSuppressedDestinationCommand,
  UpdateConfigurationSetEventDestinationCommand,
} from "@aws-sdk/client-sesv2";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertIdentical,
  assertNonNullable,
  assertObjectMatches,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simSesEventQueue,
  simSesEventSetName,
  simSesEventWelcome,
} from "../../../../test/ses/ses-event-fixture.js";
import type { SimSesEventRecord } from "./sim-ses-sending-event.js";

describe("SES event publishing", () => {
  /** The events in the order SES published them, by type. */
  function types(events: readonly SimSesEventRecord[]): readonly string[] {
    return events.map((event) => event.eventType);
  }

  it("publishes a send and a delivery for an accepted message", async () => {
    // Given a configuration set that publishes to a topic.
    const { ses, events } = await simSesEventQueue();

    // When a tagged message is sent through it.
    const sent = await ses.sendEmail(
      new SendEmailCommand({
        ...simSesEventWelcome,
        EmailTags: [{ Name: "campaign", Value: "welcome" }],
      }),
    );

    // Then both events describe the message SES accepted.
    const published = await events();

    assertArrayEquals(types(published), ["Send", "Delivery"]);
    assertObjectMatches(published[0], {
      send: {},
      mail: {
        messageId: sent.MessageId,
        source: "Welcome team <hello@example.com>",
        sourceArn: "arn:aws:ses:us-east-1:888888888888:identity/example.com",
        sendingAccountId: "888888888888",
        destination: ["someone@example.org"],
        commonHeaders: { subject: "Welcome", to: ["someone@example.org"] },
        tags: {
          "ses:configuration-set": [simSesEventSetName],
          "ses:from-domain": ["example.com"],
          campaign: ["welcome"],
        },
      },
    });
    assertObjectMatches(published[1], {
      delivery: {
        recipients: ["someone@example.org"],
        smtpResponse: "250 2.6.0 Message received",
      },
    });
  });

  it("publishes nothing for a send through no configuration set", async () => {
    // Given a configuration set that publishes to a topic.
    const { ses, events } = await simSesEventQueue();

    // When a message is sent without naming the set.
    await ses.sendEmail(
      new SendEmailCommand({
        ...simSesEventWelcome,
        ConfigurationSetName: undefined,
      }),
    );

    // Then the topic hears nothing about it.
    assertArrayEmpty(await events());
  });

  it("publishes only the event types a destination matches", async () => {
    // Given a destination narrowed to deliveries.
    const { ses, events } = await simSesEventQueue();
    const [destination] =
      ses.findConfigurationSet(simSesEventSetName)?.eventDestinations.all ?? [];

    assertNonNullable(destination);

    const update = {
      ConfigurationSetName: simSesEventSetName,
      EventDestinationName: destination.name,
    };
    const definition = {
      SnsDestination: {
        TopicArn: "arn:aws:sns:us-east-1:888888888888:orders",
      },
      MatchingEventTypes: ["DELIVERY" as const],
    };

    await ses.updateConfigurationSetEventDestination(
      new UpdateConfigurationSetEventDestinationCommand({
        ...update,
        EventDestination: { ...definition, Enabled: true },
      }),
    );

    // When a message is sent.
    await ses.sendEmail(new SendEmailCommand(simSesEventWelcome));

    // Then only its delivery is published.
    assertArrayEquals(types(await events()), ["Delivery"]);

    // And a disabled destination is told nothing.
    await ses.updateConfigurationSetEventDestination(
      new UpdateConfigurationSetEventDestinationCommand({
        ...update,
        EventDestination: definition,
      }),
    );
    await ses.sendEmail(new SendEmailCommand(simSesEventWelcome));
    assertArrayEmpty(await events());
  });

  it("publishes the bounce and complaint a test records", async () => {
    // Given an accepted message.
    const { ses, events } = await simSesEventQueue();
    const { MessageId: messageId = "" } = await ses.sendEmail(
      new SendEmailCommand(simSesEventWelcome),
    );

    await events();

    // When its recipient bounces softly, bounces hard and then complains.
    const emailAddress = "someone@example.org";
    const soft = ses.recordFeedback({
      messageId,
      emailAddress,
      reason: "BOUNCE",
      bounceType: "Transient",
      bounceSubType: "MailboxFull",
    });

    ses.recordFeedback({ messageId, emailAddress, reason: "BOUNCE" });
    ses.recordFeedback({ messageId, emailAddress, reason: "COMPLAINT" });

    // Then each is published, and the soft bounce suppressed nobody.
    const [transient, permanent, complaint] = await events();

    assertUndefined(soft);
    assertObjectMatches(transient, {
      eventType: "Bounce",
      bounce: {
        bounceType: "Transient",
        bounceSubType: "MailboxFull",
        bouncedRecipients: [{ emailAddress }],
      },
      mail: { messageId },
    });
    assertObjectMatches(permanent, {
      eventType: "Bounce",
      bounce: {
        bounceType: "Permanent",
        bounceSubType: "General",
        bouncedRecipients: [{ emailAddress, action: "failed" }],
      },
    });
    assertObjectMatches(complaint, {
      eventType: "Complaint",
      complaint: {
        complainedRecipients: [{ emailAddress }],
        complaintFeedbackType: "abuse",
        complaintSubType: null,
      },
    });
  });

  it("publishes a bounce and a complaint for suppressed recipients", async () => {
    // Given one recipient suppressed for each reason.
    const { ses, events } = await simSesEventQueue();
    const bounced = "bounced@example.org";
    const complained = "complained@example.org";

    await ses.putSuppressedDestination(
      new PutSuppressedDestinationCommand({
        EmailAddress: bounced,
        Reason: "BOUNCE",
      }),
    );
    await ses.putSuppressedDestination(
      new PutSuppressedDestinationCommand({
        EmailAddress: complained,
        Reason: "COMPLAINT",
      }),
    );

    // When a message is sent to both.
    await ses.sendEmail(
      new SendEmailCommand({
        ...simSesEventWelcome,
        Destination: { ToAddresses: [bounced, complained] },
      }),
    );

    // Then SES reports each as withheld, and delivers to neither.
    const published = await events();

    assertArrayEquals(types(published), ["Send", "Bounce", "Complaint"]);
    assertObjectMatches(published[1], {
      bounce: {
        bounceSubType: "OnAccountSuppressionList",
        bouncedRecipients: [{ emailAddress: bounced }],
      },
    });
    assertObjectMatches(published[2], {
      complaint: {
        complaintSubType: "OnAccountSuppressionList",
        complainedRecipients: [{ emailAddress: complained }],
      },
    });
  });

  it("rejects a message that carries the EICAR test virus", async () => {
    // Given the standard antivirus test file as an attachment.
    const { ses, events } = await simSesEventQueue();
    const testVirus = [
      String.raw`X5O!P%@AP[4\PZX54(P^)7CC)7}$`,
      "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*",
    ].join("");

    // When it is sent.
    await ses.sendEmail(
      new SendEmailCommand({
        ...simSesEventWelcome,
        Content: {
          Simple: {
            ...simSesEventWelcome.Content.Simple,
            Attachments: [
              {
                FileName: "sample.txt",
                RawContent: new TextEncoder().encode(testVirus),
              },
            ],
          },
        },
      }),
    );

    // Then SES accepts the message and then rejects it.
    const published = await events();

    assertArrayEquals(types(published), ["Send", "Reject"]);
    assertObjectMatches(published[1], { reject: { reason: "Bad content" } });
  });

  it("plays the scenario of each mailbox simulator address", async () => {
    // Given the addresses AWS documents for its mailbox simulator.
    const { ses, events } = await simSesEventQueue();
    const at = (mailbox: string): string =>
      `${mailbox}@simulator.amazonses.com`;

    // When one message goes to all of them.
    await ses.sendEmail(
      new SendEmailCommand({
        ...simSesEventWelcome,
        Destination: {
          ToAddresses: [at("success"), at("bounce+order-1")],
          CcAddresses: [at("ooto"), at("suppressionlist")],
          BccAddresses: [at("complaint")],
        },
      }),
    );

    // Then each has its own outcome.
    const published = await events();
    const bounces = published.flatMap((event) =>
      "bounce" in event ? [event.bounce] : [],
    );

    assertArrayEquals(types(published), [
      "Send",
      "Delivery",
      "Bounce",
      "Bounce",
      "Bounce",
      "Complaint",
    ]);
    assertArrayEquals(
      bounces.map((bounce) => `${bounce.bounceType} ${bounce.bounceSubType}`),
      ["Permanent General", "Permanent Suppressed", "Transient AutoReply"],
    );
    assertIdentical(
      bounces[0]?.bouncedRecipients[0]?.emailAddress,
      at("bounce+order-1"),
    );

    // And none of them joins the account suppression list.
    const listed = await ses.listSuppressedDestinations({ input: {} });

    assertArrayEmpty(listed.SuppressedDestinationSummaries ?? []);
  });
});
