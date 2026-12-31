import {
  SendBulkEmailCommand,
  SendEmailCommand,
  type SendEmailCommandInput,
} from "@aws-sdk/client-sesv2";
import {
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertObjectEquals,
  assertUndefined,
} from "@kensio/smartass";
import { beforeEach, describe, it, vi } from "vitest";

import {
  simSesEventQueue,
  simSesEventSetName,
  simSesEventWelcome,
} from "../../../../test/ses/ses-event-fixture.js";

describe("SES rendering failure events", () => {
  const missingName = "Attribute 'name' is not present in the rendering data.";

  beforeEach(() => {
    vi.spyOn(console, "warn").mockReturnValue();
  });

  it("publishes a failure for a message that did not render", async () => {
    // Given a stored template that needs a name, and a set publishing events.
    const { ses, events } = await simSesEventQueue();

    await ses.createEmailTemplate({
      input: {
        TemplateName: "welcome",
        TemplateContent: { Subject: "Welcome", Text: "Hi {{name}}" },
      },
    });

    // When a message is sent from it without one.
    const { MessageId: messageId } = await ses.sendEmail(
      new SendEmailCommand({
        ...simSesEventWelcome,
        Content: { Template: { TemplateName: "welcome" } },
      } satisfies SendEmailCommandInput),
    );

    // Then the send is followed by the failure, and nothing is delivered.
    const published = await events();

    assertArrayEquals(
      published.map((event) => event.eventType),
      ["Send", "Rendering Failure"],
    );

    // And the failure has the fields the SES guide shows, with no headers.
    const failed = published[1];

    assertNonNullable(failed);
    assertObjectEquals("failure" in failed ? failed.failure : undefined, {
      errorMessage: missingName,
      templateName: "welcome",
    });
    assertIdentical(failed.mail.messageId, messageId);
    assertUndefined(failed.mail.headers);
    assertUndefined(failed.mail.commonHeaders);
  });

  it("accepts a bulk entry that does not render, and sends the rest", async () => {
    // Given a set publishing events.
    const { ses, events } = await simSesEventQueue();

    // When one of two entries has no name for the inline template.
    const { BulkEmailEntryResults } = await ses.sendBulkEmail(
      new SendBulkEmailCommand({
        FromEmailAddress: simSesEventWelcome.FromEmailAddress,
        ConfigurationSetName: simSesEventSetName,
        DefaultContent: {
          Template: { TemplateContent: { Subject: "Hi", Text: "Hi {{name}}" } },
        },
        BulkEmailEntries: [
          { Destination: { ToAddresses: ["first@example.org"] } },
          {
            Destination: { ToAddresses: ["second@example.org"] },
            ReplacementEmailContent: {
              ReplacementTemplate: {
                ReplacementTemplateData: '{"name":"Ada"}',
              },
            },
          },
        ],
      }),
    );

    // Then both entries are accepted with an id.
    assertNonNullable(BulkEmailEntryResults);
    assertArrayEquals(
      BulkEmailEntryResults.map((entry) => entry.Status),
      ["SUCCESS", "SUCCESS"],
    );

    // And only the one that rendered went out.
    const [sent] = ses.sentEmails();

    assertArrayLength(ses.sentEmails(), 1);
    assertIdentical(sent?.messageId, BulkEmailEntryResults[1]?.MessageId);

    // And the other is a rendering failure naming no stored template.
    const [failure] = ses.renderingFailures();
    const published = await events();
    const failed = published.find((event) => "failure" in event);

    assertNonNullable(failure);
    assertIdentical(failure.messageId, BulkEmailEntryResults[0]?.MessageId);
    assertNonNullable(failed);
    assertObjectEquals("failure" in failed ? failed.failure : undefined, {
      errorMessage: missingName,
    });
  });
});
