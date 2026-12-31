import { SendEmailCommand } from "@aws-sdk/client-sesv2";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertObjectMatches,
  assertThrowsErrorAsync,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simAwsSendingEmail,
  simSesEventSetName,
} from "../../../test/ses/ses-event-fixture.js";
import type { SimSesSentEmail } from "./email/sim-ses-sent-email.js";
import { SimSesBadRequestException } from "./error/sim-ses.error.js";

describe("SES raw messages", () => {
  /** Send a MIME message, with nothing else on the request unless given. */
  async function sendRaw(
    lines: readonly string[],
    input: Partial<SendEmailCommand["input"]> = {},
    encoding: BufferEncoding = "utf8",
  ): Promise<SimSesSentEmail> {
    const { ses } = await simAwsSendingEmail();
    const Data = Buffer.from(lines.join("\r\n"), encoding);

    await ses.sendEmail(
      new SendEmailCommand({ ...input, Content: { Raw: { Data } } }),
    );

    const [email] = ses.sentEmails();

    assertNonNullable(email);

    return email;
  }

  const envelope = [
    'From: "Welcome team" <hello@example.com>',
    'To: "Lovelace, Ada" <ada@example.org>, grace@example.org',
    "Subject: Welcome",
  ];

  it("reads the message a MIME composer writes", async () => {
    // Given a message with both bodies and an attachment, as Nodemailer
    // composes one.
    const lines = [
      ...envelope,
      "Cc: copy@example.org",
      "Bcc: blind@example.org",
      "Reply-To: support@example.com",
      "X-Order-Id: order-1",
      "Message-ID: <generated@example.com>",
      "MIME-Version: 1.0",
      'Content-Type: multipart/mixed; boundary="outer"',
      "",
      "This is a multi-part message.",
      "--outer",
      'Content-Type: multipart/alternative; boundary="inner"',
      "",
      "--inner",
      "Content-Type: text/plain; charset=utf-8",
      "Content-Transfer-Encoding: quoted-printable",
      "",
      "Total =C2=A35, with a line that is=",
      " folded",
      "--inner",
      "Content-Type: text/html; charset=utf-8",
      "Content-Transfer-Encoding: base64",
      "",
      Buffer.from("<p>Total £5</p>").toString("base64"),
      "--inner--",
      "--outer",
      "Content-Type: application/pdf; name=receipt.pdf",
      "Content-Transfer-Encoding: base64",
      'Content-Disposition: attachment; filename="receipt.pdf"',
      "Content-ID: <receipt>",
      "",
      Buffer.from("receipt").toString("base64"),
      "--outer--",
      "epilogue",
    ];

    // When it is sent with nothing else on the request.
    const email = await sendRaw(lines);

    // Then the message is recorded as its own headers and parts say.
    assertIdentical(
      email.fromEmailAddress,
      '"Welcome team" <hello@example.com>',
    );
    assertArrayEquals(email.destination.toAddresses, [
      '"Lovelace, Ada" <ada@example.org>',
      "grace@example.org",
    ]);
    assertArrayEquals(email.destination.ccAddresses, ["copy@example.org"]);
    assertArrayEquals(email.destination.bccAddresses, ["blind@example.org"]);
    assertArrayEquals(email.replyToAddresses, ["support@example.com"]);
    assertIdentical(email.subject, "Welcome");
    assertIdentical(email.body.text, "Total £5, with a line that is folded");
    assertIdentical(email.body.html, "<p>Total £5</p>");
    assertArrayLength(email.headers, 1);
    assertObjectMatches(email.headers[0], {
      name: "X-Order-Id",
      value: "order-1",
    });
    assertArrayLength(email.attachments, 1);

    const [attachment] = email.attachments;

    assertObjectMatches(attachment, {
      fileName: "receipt.pdf",
      contentType: "application/pdf",
      contentDisposition: "ATTACHMENT",
      contentId: "receipt",
      contentTransferEncoding: "BASE64",
    });
    assertIdentical(
      Buffer.from(attachment.rawContent).toString("utf8"),
      "receipt",
    );

    // And the bytes that were sent are kept.
    assertNonNullable(email.rawMessage);
    assertIdentical(
      Buffer.from(email.rawMessage).toString("utf8"),
      lines.join("\r\n"),
    );
  });

  it("prefers what the request says over the message's headers", async () => {
    // Given a message that names a sender, recipients and a set.
    const lines = [
      ...envelope,
      "X-SES-CONFIGURATION-SET: never-created",
      "X-SES-MESSAGE-TAGS: campaign=header",
      "",
      "Hi",
    ];

    // When the request names others.
    const email = await sendRaw(lines, {
      FromEmailAddress: "orders@example.com",
      Destination: { ToAddresses: ["someone@example.org"] },
      ReplyToAddresses: ["help@example.com"],
      ConfigurationSetName: simSesEventSetName,
      EmailTags: [{ Name: "campaign", Value: "request" }],
    });

    // Then the request decides who it is from and who gets it.
    assertIdentical(email.fromEmailAddress, "orders@example.com");
    assertArrayEquals(email.recipients, ["someone@example.org"]);
    assertArrayEquals(email.replyToAddresses, ["help@example.com"]);
    assertIdentical(email.configurationSetName, simSesEventSetName);
    assertArrayLength(email.emailTags, 1);
    assertIdentical(email.emailTags[0].value, "request");
  });

  it("takes the configuration set and tags from SES headers", async () => {
    // Given a message with the headers the SMTP interface reads.
    const email = await sendRaw([
      ...envelope,
      `X-SES-CONFIGURATION-SET: ${simSesEventSetName}`,
      "X-SES-MESSAGE-TAGS: campaign=welcome, tenant=acme",
      "Return-Path: <bounces@example.com>",
      "",
      "Hi",
    ]);

    // Then they apply, and are taken off the message.
    assertIdentical(email.configurationSetName, simSesEventSetName);
    assertArrayEquals(
      email.emailTags.map(({ name, value }) => `${name}=${value}`),
      ["campaign=welcome", "tenant=acme"],
    );
    assertIdentical(
      email.feedbackForwardingEmailAddress,
      "bounces@example.com",
    );
    assertArrayEmpty(email.headers);
  });

  it("decodes headers and bodies in other character sets", async () => {
    // Given encoded words, an RFC 2231 file name and a Latin-1 body.
    const email = await sendRaw(
      [
        "From: hello@example.com",
        "To: ada@example.org",
        "Subject: =?utf-8?B?Q2Fmw6k=?= =?iso-8859-1?Q?_cr=E8me?=",
        " and a folded line",
        "a line with no colon",
        "Content-Type: multipart/mixed; boundary=part",
        "",
        "--part",
        "Content-Type: text/plain; charset=iso-8859-1",
        "",
        "Voilà",
        "--part",
        "Content-Type: image/png",
        "Content-Disposition: inline; filename*=UTF-8''caf%C3%A9.png",
        "Content-Transfer-Encoding: binary",
        "",
        "image",
        "--part",
        "",
        "a second text part, with no headers",
        "--part",
        "Content-Type: application/octet-stream",
        "",
        "nameless",
      ],
      {},
      "latin1",
    );

    // Then the text is what the sender wrote.
    assertIdentical(email.subject, "Café crème and a folded line");
    assertIdentical(email.body.text, "Voilà");
    assertUndefined(email.body.html);
    assertArrayEquals(
      email.attachments.map(({ fileName }) => fileName),
      ["café.png", "", ""],
    );
    assertIdentical(email.attachments[0]?.contentDisposition, "INLINE");
    assertUndefined(email.attachments[0].contentTransferEncoding);
  });

  it("reads a character set nobody knows as UTF-8", async () => {
    // Given a body in a made-up character set, and no subject.
    const email = await sendRaw([
      "From: hello@example.com",
      "To: ada@example.org",
      String.raw`Content-Type: text/plain; charset="made-\up"`,
      "",
      "Hi £5",
    ]);

    assertIdentical(email.body.text, "Hi £5");
    assertIdentical(email.subject, "");
  });

  it.each([
    ["no data", []],
    ["no sender", ["To: ada@example.org", "", "Hi"]],
    ["no recipient", ["From: hello@example.com", "", "Hi"]],
    ["no body or recipient", ["From: hello@example.com"]],
    [
      "a malformed tag",
      [...envelope, "X-SES-MESSAGE-TAGS: campaign", "", "Hi"],
    ],
  ])("refuses a message with %s", async (_, lines) => {
    // When the message is sent.
    const error = await assertThrowsErrorAsync(async () => {
      await sendRaw(lines);
    });

    // Then it is a bad request.
    assertInstanceOf(error, SimSesBadRequestException);
  });
});
