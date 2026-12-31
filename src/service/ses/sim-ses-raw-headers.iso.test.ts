import { SendEmailCommand } from "@aws-sdk/client-sesv2";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simAwsSendingEmail,
  simSesEventQueue,
  simSesEventSetName,
  simSesEventWelcome,
} from "../../../test/ses/ses-event-fixture.js";
import type { SimSesSentEmail } from "./email/sim-ses-sent-email.js";
import { SimSesBadRequestException } from "./error/sim-ses.error.js";
import type { SimSesV2 } from "./sim-ses-v2.js";

describe("SES raw message headers", () => {
  const envelope = ["From: hello@example.com", "To: ada@example.org"];

  async function send(ses: SimSesV2, lines: readonly string[]): Promise<void> {
    const Data = Buffer.from(lines.join("\r\n"));

    await ses.sendEmail(new SendEmailCommand({ Content: { Raw: { Data } } }));
  }

  async function sent(lines: readonly string[]): Promise<SimSesSentEmail> {
    const { ses } = await simAwsSendingEmail();

    await send(ses, lines);

    const [email] = ses.sentEmails();

    assertNonNullable(email);

    return email;
  }

  it.each([
    [
      "a comment",
      "Ada (maths (and engines), London) <ada@example.org>, grace@example.org",
      [
        "Ada (maths (and engines), London) <ada@example.org>",
        "grace@example.org",
      ],
    ],
    [
      "an encoded name",
      "=?UTF-8?Q?Doe=2C_Jos=C3=A9?= <jose@example.org>, grace@example.org",
      ["Doe, José <jose@example.org>", "grace@example.org"],
    ],
    [
      "a quoted name with escapes",
      String.raw`"Ada \"(, <\" L" <ada@example.org>, grace@example.org`,
      [String.raw`"Ada \"(, <\" L" <ada@example.org>`, "grace@example.org"],
    ],
  ])("keeps a comma in %s within its address", async (_, to, addresses) => {
    // Given a recipient whose name has a comma in it, and another after it.
    const email = await sent([
      "From: hello@example.com",
      `To: ${to}`,
      "",
      "Hi",
    ]);

    // Then there are two recipients.
    assertArrayEquals(email.destination.toAddresses, addresses);
  });

  it.each([
    ["a?= =?b", "a?= =?b"],
    ["=?ISO-8859-1*fr?Q?caf=E9?=", "café"],
    ["=?utf-8?Q?one?= =?utf-8?Q?two?= =?utf-8?Q?three?= x", "onetwothree x"],
  ])("reads the subject %s", async (written, subject) => {
    const email = await sent([...envelope, `Subject: ${written}`, "", "Hi"]);

    assertIdentical(email.subject, subject);
  });

  it.each([
    ["filename*0*=UTF-8''caf%C3%A9; filename*1*=.pdf", "café.pdf"],
    ['filename*1="b.pdf"; filename*0="a-"', "a-b.pdf"],
    [
      "filename*=UTF-8''it's%20caf%C3%A9.pdf; filename=cafe.pdf",
      "it's café.pdf",
    ],
    ["filename*0*=iso-8859-1'fr'caf%E9; filename*1=.pdf", "café.pdf"],
    ["filename=plain.pdf; *=ignored", "plain.pdf"],
  ])("names an attachment from %s", async (parameters, fileName) => {
    const email = await sent([
      ...envelope,
      "Content-Type: application/pdf",
      `Content-Disposition: attachment; ${parameters}`,
      "",
      "receipt",
    ]);

    assertIdentical(email.attachments[0]?.fileName, fileName);
  });

  it("keeps the space before a soft line break", async () => {
    // Given a quoted-printable body wrapped after a space.
    const email = await sent([
      ...envelope,
      "Content-Transfer-Encoding: quoted-printable",
      "",
      "hello =",
      "world",
    ]);

    assertIdentical(email.body.text, "hello world");
  });

  it.each([
    ["no blank line after its headers", envelope],
    ["two subjects", [...envelope, "Subject: a", "subject: b", "", "Hi"]],
    [
      "a tag value holding an equals sign",
      [...envelope, "X-SES-MESSAGE-TAGS: campaign=a=b", "", "Hi"],
    ],
  ])("refuses a message with %s", async (_, lines) => {
    // When the message is sent.
    const { ses } = await simAwsSendingEmail();
    const error = await assertThrowsErrorAsync(async () => {
      await send(ses, lines);
    });

    // Then it is a bad request, and nothing was recorded.
    assertInstanceOf(error, SimSesBadRequestException);
    assertArrayEmpty(ses.sentEmails());
  });

  it("refuses content of two kinds", async () => {
    // Given a request with a raw message and a simple one.
    const { ses } = await simAwsSendingEmail();
    const Data = Buffer.from([...envelope, "", "Hi"].join("\r\n"));
    const error = await assertThrowsErrorAsync(async () => {
      await ses.sendEmail(
        new SendEmailCommand({
          ...simSesEventWelcome,
          Content: {
            ...simSesEventWelcome.Content,
            Raw: { Data },
          },
        }),
      );
    });

    // Then neither is sent.
    assertInstanceOf(error, SimSesBadRequestException);
    assertStringIncludes(error.message, "only one of");
    assertArrayEmpty(ses.sentEmails());
  });

  it.each([
    [
      ["Content-Type: text/calendar; method=REQUEST"],
      "text/calendar; method=REQUEST",
    ],
    [[], "text/plain; charset=UTF-8"],
  ])("publishes the content type of %j", async (headers, contentType) => {
    // Given a set that publishes its events.
    const { ses, events } = await simSesEventQueue();

    // When a raw message goes through it.
    await send(ses, [
      ...envelope,
      `X-SES-CONFIGURATION-SET: ${simSesEventSetName}`,
      ...headers,
      "",
      "Hi",
    ]);

    // Then the event has the header the message was sent with.
    const [event] = await events();

    assertIdentical(
      event?.mail.headers?.find(({ name }) => name === "Content-Type")?.value,
      contentType,
    );
  });
});
