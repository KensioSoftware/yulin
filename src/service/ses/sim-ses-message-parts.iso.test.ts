import { GetAccountCommand, SendEmailCommand } from "@aws-sdk/client-sesv2";
import {
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simAwsSendingEmail,
  simSesEventSetName,
  simSesEventWelcome,
} from "../../../test/ses/ses-event-fixture.js";
import { SimAws } from "../aws/sim-aws.js";
import { SimIamAccessDenied } from "../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../iam/role/sim-iam-role-with-policy.factory.js";
import type { SimSesMessageHeaderInput } from "./command/send/send.command.js";
import {
  SimSesBadRequestException,
  SimSesMessageRejected,
} from "./error/sim-ses.error.js";

describe("SES message headers, tags and conditions", () => {
  const simple = simSesEventWelcome.Content.Simple;

  it("records the headers and tags of a message", async () => {
    // Given a message with a custom header and SES's own feedback ID tag.
    const { ses } = await simAwsSendingEmail();

    // When it is sent.
    await ses.sendEmail(
      new SendEmailCommand({
        ...simSesEventWelcome,
        FeedbackForwardingEmailAddress: "Bounces <bounces@example.com>",
        EmailTags: [
          { Name: "campaign", Value: "welcome" },
          { Name: "ses:feedback-id-a", Value: "tenant-1" },
        ],
        Content: {
          Simple: {
            ...simple,
            Headers: [
              { Name: "List-Unsubscribe", Value: "<https://example.com/off>" },
            ],
          },
        },
      }),
    );

    // Then a test can read them all.
    const [email] = ses.sentEmails();

    assertNonNullable(email);
    assertArrayLength(email.headers, 1);
    assertObjectEquals(email.headers[0], {
      name: "List-Unsubscribe",
      value: "<https://example.com/off>",
    });
    assertArrayLength(email.emailTags, 2);
    assertIdentical(email.emailTags[1].name, "ses:feedback-id-a");
    assertIdentical(
      email.feedbackForwardingEmailAddress,
      "bounces@example.com",
    );
  });

  it("attaches files to a template send", async () => {
    // Given an inline template with a header and an attachment.
    const { ses } = await simAwsSendingEmail();

    // When it is sent.
    await ses.sendEmail(
      new SendEmailCommand({
        ...simSesEventWelcome,
        Content: {
          Template: {
            TemplateContent: { Subject: "Receipt", Text: "Attached" },
            Headers: [{ Name: "X-Order-Id", Value: "order-1" }],
            Attachments: [
              { FileName: "receipt.pdf", RawContent: Buffer.from("receipt") },
            ],
          },
        },
      }),
    );

    // Then the recorded message has both.
    const [email] = ses.sentEmails();

    assertNonNullable(email);
    assertArrayLength(email.headers, 1);
    assertArrayLength(email.attachments, 1);
    assertIdentical(email.attachments[0].fileName, "receipt.pdf");
  });

  const withHeaders = (Headers: readonly SimSesMessageHeaderInput[]) => ({
    Content: { Simple: { ...simple, Headers } },
  });
  const withHeader = (Name?: string, Value?: string) =>
    withHeaders([{ Name, Value }]);

  it.each<[string, object]>([
    ["a header SES sets itself", withHeader("subject", "Hi")],
    ["a header with no name", withHeader(undefined, "1")],
    ["a header with a line break", withHeader("X-Order", "1\r\nBcc: a@b.com")],
    ["a header with no value", withHeader("X-Order")],
    ["a header over 996 characters", withHeader("X-Test", "a".repeat(991))],
    [
      "a second List-Unsubscribe",
      withHeaders([
        { Name: "List-Unsubscribe", Value: "<https://example.com/a>" },
        { Name: "list-unsubscribe", Value: "<https://example.com/b>" },
      ]),
    ],
    ["a tag with a space", { EmailTags: [{ Name: "a", Value: "b c" }] }],
    ["a tag with no name", { EmailTags: [{ Value: "b" }] }],
    ["a tag with no value", { EmailTags: [{ Name: "a" }] }],
    [
      "more than 50 recipients",
      {
        Destination: {
          ToAddresses: Array.from(
            { length: 51 },
            (_, index) => `reader-${String(index)}@example.org`,
          ),
        },
      },
    ],
  ])("refuses %s", async (_, changes) => {
    // Given a message that is wrong in one way.
    const { ses } = await simAwsSendingEmail();

    // When it is sent.
    const error = await assertThrowsErrorAsync(async () => {
      await ses.sendEmail({
        input: { ...simSesEventWelcome, ...changes },
      });
    });

    // Then SES refuses it.
    assertInstanceOf(error, SimSesBadRequestException);
  });

  it("sends to the mailbox simulator from the sandbox, outside the quota", async () => {
    // Given a sandboxed account that has verified its sender only.
    const ses = new SimAws().sesV2();

    ses.verifyIdentity("example.com");

    // When it sends to the mailbox simulator.
    await ses.sendEmail(
      new SendEmailCommand({
        ...simSesEventWelcome,
        ConfigurationSetName: undefined,
        Destination: { ToAddresses: ["bounce@simulator.amazonses.com"] },
      }),
    );

    // Then the message is accepted, and counts for nothing.
    const { SendQuota } = await ses.getAccount(new GetAccountCommand({}));

    assertArrayLength(ses.sentEmails(), 1);
    assertIdentical(SendQuota?.SentLast24Hours, 0);
  });

  it("takes a header of 996 characters, and repeats of a custom one", async () => {
    // Given the longest header SES takes, written twice.
    const { ses } = await simAwsSendingEmail();
    const header = { Name: "X-Test", Value: "a".repeat(990) };

    // When it is sent.
    await ses.sendEmail({
      input: { ...simSesEventWelcome, ...withHeaders([header, header]) },
    });

    assertArrayLength(ses.sentEmails()[0]?.headers, 2);
  });

  it.each(["@simulator.amazonses.com", "simulator.amazonses.com"])(
    "refuses %s from the sandbox, as it names no mailbox",
    async (recipient) => {
      // Given a sandboxed account that has verified its sender only.
      const ses = new SimAws().sesV2();

      ses.verifyIdentity("example.com");

      // When it sends to the simulator's domain with no mailbox.
      const error = await assertThrowsErrorAsync(async () => {
        await ses.sendEmail(
          new SendEmailCommand({
            ...simSesEventWelcome,
            ConfigurationSetName: undefined,
            Destination: { ToAddresses: [recipient] },
          }),
        );
      });

      // Then it is refused as any unverified recipient is.
      assertInstanceOf(error, SimSesMessageRejected);
    },
  );

  it("asks IAM about the action the content needs", async () => {
    // Given a caller allowed to send formatted messages only.
    const { simAws, ses } = await simAwsSendingEmail();
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["ses:SendEmail"] },
      simAws,
    );
    const caller = { kind: "arn", arn: role.Arn } as const;

    await ses.sendEmail(new SendEmailCommand(simSesEventWelcome), { caller });

    // When it sends a raw message.
    const error = await assertThrowsErrorAsync(async () => {
      await ses.sendEmail(
        new SendEmailCommand({
          ...simSesEventWelcome,
          Content: { Raw: { Data: Buffer.from("Subject: Hi\r\n\r\nHi") } },
        }),
        { caller },
      );
    });

    // Then IAM refuses it for the raw action.
    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(error.message, "ses:SendRawEmail");
    assertArrayLength(ses.sentEmails(), 1);
    assertIdentical(ses.sentEmails()[0]?.callerIdentity, "ApplicationRole");
  });

  it("asks IAM about the configuration set of a send", async () => {
    // Given a caller allowed to use the identity alone.
    const { simAws, ses } = await simAwsSendingEmail();
    const role = await simIamRoleWithPolicyFactory.make(
      {
        actions: ["ses:SendEmail"],
        resource: "arn:aws:ses:us-east-1:888888888888:identity/example.com",
      },
      simAws,
    );

    // When it sends through a configuration set.
    const error = await assertThrowsErrorAsync(async () => {
      await ses.sendEmail(new SendEmailCommand(simSesEventWelcome), {
        caller: { kind: "arn", arn: role.Arn },
      });
    });

    // Then the set is what IAM refuses it over.
    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(
      error.message,
      `configuration-set/${simSesEventSetName}`,
    );
  });

  it.each<[string, string | readonly string[], object, boolean]>([
    ["ses:Recipients", "*@example.org", {}, true],
    ["ses:Recipients", "*@example.net", {}, false],
    ["ses:FromDisplayName", "Welcome team", {}, true],
    ["ses:FromDisplayName", "Accounts", {}, false],
    [
      "ses:FromDisplayName",
      'A "B"',
      { FromEmailAddress: String.raw`"A \"B\"" <hello@example.com>` },
      true,
    ],
    [
      "ses:FeedbackAddress",
      "bounces@example.com",
      { FeedbackForwardingEmailAddress: "bounces@example.com" },
      true,
    ],
    ["ses:FeedbackAddress", "bounces@example.com", {}, false],
    ["ses:ApiVersion", "2", {}, true],
  ])("compares %s with %s", async (key, wanted, changes, isAllowed) => {
    // Given a caller allowed to send where the condition holds.
    const { simAws, ses } = await simAwsSendingEmail();
    const operator =
      key === "ses:Recipients" ? "ForAllValues:StringLike" : "StringEquals";
    const role = await simIamRoleWithPolicyFactory.make(
      {
        actions: ["ses:SendEmail"],
        condition: { [operator]: { [key]: wanted } },
      },
      simAws,
    );
    const send = async (): Promise<void> => {
      await ses.sendEmail(
        new SendEmailCommand({ ...simSesEventWelcome, ...changes }),
        { caller: { kind: "arn", arn: role.Arn } },
      );
    };

    // When it sends, then the condition decides.
    if (isAllowed) {
      await send();
      assertArrayLength(ses.sentEmails(), 1);
    } else {
      assertInstanceOf(await assertThrowsErrorAsync(send), SimIamAccessDenied);
    }
  });
});
