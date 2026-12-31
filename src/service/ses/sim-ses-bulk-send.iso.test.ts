import {
  CreateEmailTemplateCommand,
  SendBulkEmailCommand,
  type SendBulkEmailCommandInput,
} from "@aws-sdk/client-sesv2";
import {
  assertArrayEmpty,
  assertArrayEquals,
  assertArrayLength,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simAwsSendingEmail,
  simSesEventSetName,
} from "../../../test/ses/ses-event-fixture.js";
import { SimIamAccessDenied } from "../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../iam/role/sim-iam-role-with-policy.factory.js";
import {
  SimSesBadRequestException,
  SimSesUnsupportedOperationException,
} from "./error/sim-ses.error.js";
import type { SimSesV2 } from "./sim-ses-v2.js";

describe("SES SendBulkEmail", () => {
  const ada = { Destination: { ToAddresses: ["ada@example.org"] } };
  const grace = { Destination: { ToAddresses: ["grace@example.org"] } };

  const newsletter = {
    FromEmailAddress: "hello@example.com",
    DefaultContent: {
      Template: {
        TemplateName: "newsletter",
        TemplateData: JSON.stringify({ name: "reader" }),
      },
    },
    BulkEmailEntries: [ada, grace],
  } satisfies SendBulkEmailCommandInput;

  async function sesWithTemplate(): Promise<SimSesV2> {
    const { ses } = await simAwsSendingEmail();

    await ses.createEmailTemplate(
      new CreateEmailTemplateCommand({
        TemplateName: "newsletter",
        TemplateContent: { Subject: "News", Text: "Hi {{name}}" },
      }),
    );

    return ses;
  }

  async function statuses(
    ses: SimSesV2,
    changes: Partial<SendBulkEmailCommandInput> = {},
  ): Promise<readonly (string | undefined)[]> {
    const { BulkEmailEntryResults } = await ses.sendBulkEmail(
      new SendBulkEmailCommand({ ...newsletter, ...changes }),
    );

    return (BulkEmailEntryResults ?? []).map(({ Status }) => Status);
  }

  it("sends one message to each destination", async () => {
    // Given a stored template.
    const ses = await sesWithTemplate();

    // When it is sent with data and tags replaced for one destination.
    const sent = await ses.sendBulkEmail(
      new SendBulkEmailCommand({
        ...newsletter,
        ConfigurationSetName: simSesEventSetName,
        ReplyToAddresses: ["support@example.com"],
        FeedbackForwardingEmailAddress: "bounces@example.com",
        DefaultEmailTags: [
          { Name: "campaign", Value: "news" },
          { Name: "audience", Value: "all" },
        ],
        DefaultContent: {
          Template: {
            ...newsletter.DefaultContent.Template,
            Headers: [
              { Name: "X-Batch", Value: "1" },
              { Name: "X-Reader", Value: "any" },
            ],
          },
        },
        BulkEmailEntries: [
          {
            ...ada,
            ReplacementTags: [{ Name: "audience", Value: "vip" }],
            ReplacementHeaders: [{ Name: "x-reader", Value: "ada" }],
            ReplacementEmailContent: {
              ReplacementTemplate: {
                ReplacementTemplateData: JSON.stringify({ name: "Ada" }),
              },
            },
          },
          {
            ...grace,
            ReplacementEmailContent: {
              ReplacementTemplate: { ReplacementTemplateData: "{ }" },
            },
          },
        ],
      }),
    );

    // Then each destination gets its own message, with its own data.
    const [toAda, toGrace] = ses.sentEmails();

    assertNonNullable(toAda);
    assertNonNullable(toGrace);
    assertArrayEquals(
      (sent.BulkEmailEntryResults ?? []).map(({ MessageId }) => MessageId),
      [toAda.messageId, toGrace.messageId],
    );
    assertArrayEquals(toAda.recipients, ["ada@example.org"]);
    assertIdentical(toAda.body.text, "Hi Ada");
    assertIdentical(toGrace.body.text, "Hi reader");
    assertArrayEquals(toAda.replyToAddresses, ["support@example.com"]);
    assertIdentical(
      toAda.feedbackForwardingEmailAddress,
      "bounces@example.com",
    );
    assertIdentical(toAda.configurationSetName, simSesEventSetName);

    // And replacements take the place of the defaults they name.
    const written = (
      parts: readonly { readonly name: string; readonly value: string }[],
    ): readonly string[] => parts.map(({ name, value }) => `${name}=${value}`);

    assertArrayEquals(written(toAda.emailTags), [
      "campaign=news",
      "audience=vip",
    ]);
    assertArrayEquals(written(toGrace.emailTags), [
      "campaign=news",
      "audience=all",
    ]);
    assertArrayEquals(written(toAda.headers), ["X-Batch=1", "x-reader=ada"]);
    assertArrayEquals(written(toGrace.headers), ["X-Batch=1", "X-Reader=any"]);
  });

  it("reports a failure on the entry it belongs to", async () => {
    // Given one entry whose data is not JSON.
    const ses = await sesWithTemplate();

    // When it is sent with one that is fine.
    const { BulkEmailEntryResults } = await ses.sendBulkEmail(
      new SendBulkEmailCommand({
        ...newsletter,
        BulkEmailEntries: [
          {
            ...ada,
            ReplacementEmailContent: {
              ReplacementTemplate: { ReplacementTemplateData: "not JSON" },
            },
          },
          grace,
        ],
      }),
    );

    // Then the request succeeds, and only the good one is sent.
    assertArrayLength(BulkEmailEntryResults, 2);
    assertIdentical(BulkEmailEntryResults[0].Status, "INVALID_PARAMETER");
    assertNonNullable(BulkEmailEntryResults[0].Error);
    assertIdentical(BulkEmailEntryResults[1].Status, "SUCCESS");
    assertArrayLength(ses.sentEmails(), 1);
  });

  it("answers with a status for each reason a send is refused", async () => {
    // Given a paused configuration set.
    const ses = await sesWithTemplate();

    await ses.createConfigurationSet({
      input: {
        ConfigurationSetName: "paused",
        SendingOptions: { SendingEnabled: false },
      },
    });

    // When each kind of refusal is met.
    const entry = { BulkEmailEntries: [ada] };
    const unverified = await statuses(ses, {
      ...entry,
      FromEmailAddress: "hello@example.net",
    });
    const missingSet = await statuses(ses, {
      ...entry,
      ConfigurationSetName: "absent",
    });
    const pausedSet = await statuses(ses, {
      ...entry,
      ConfigurationSetName: "paused",
    });
    const missingTemplate = await statuses(ses, {
      ...entry,
      DefaultContent: { Template: { TemplateName: "absent" } },
    });

    await ses.putAccountSendingAttributes();

    const pausedAccount = await statuses(ses, entry);

    // Then each has the status SES gives it.
    assertArrayEquals(unverified, ["MESSAGE_REJECTED"]);
    assertArrayEquals(missingSet, ["CONFIGURATION_SET_NOT_FOUND"]);
    assertArrayEquals(pausedSet, ["CONFIGURATION_SET_SENDING_PAUSED"]);
    assertArrayEquals(missingTemplate, ["TEMPLATE_NOT_FOUND"]);
    assertArrayEquals(pausedAccount, ["ACCOUNT_SENDING_PAUSED"]);
    assertArrayEmpty(ses.sentEmails());
  });

  it("refuses a request with no entries, too many or no template", async () => {
    // Given a stored template.
    const ses = await sesWithTemplate();
    const requests: readonly SendBulkEmailCommandInput[] = [
      { ...newsletter, BulkEmailEntries: undefined },
      {
        ...newsletter,
        BulkEmailEntries: Array.from({ length: 51 }, () => ada),
      },
      { ...newsletter, DefaultContent: {} },
    ];

    // When each is sent.
    const errors = await Promise.all(
      requests.map(
        async (request) =>
          await assertThrowsErrorAsync(async () => {
            await ses.sendBulkEmail(new SendBulkEmailCommand(request));
          }),
      ),
    );

    // Then the whole request is refused.
    for (const error of errors) {
      assertInstanceOf(error, SimSesBadRequestException);
    }
  });

  it("refuses what is not simulated by name", async () => {
    // Given a stored template.
    const ses = await sesWithTemplate();

    // When the request names a tenant.
    const error = await assertThrowsErrorAsync(async () => {
      await ses.sendBulkEmail(
        new SendBulkEmailCommand({ ...newsletter, TenantName: "acme" }),
      );
    });

    assertInstanceOf(error, SimSesUnsupportedOperationException);
    assertStringIncludes(error.message, "SendBulkEmail refuses TenantName");
  });

  it("sends nothing where it cannot render one of the entries", async () => {
    // Given a second entry with an object where the template wants text.
    const ses = await sesWithTemplate();
    const error = await assertThrowsErrorAsync(async () => {
      await ses.sendBulkEmail(
        new SendBulkEmailCommand({
          ...newsletter,
          BulkEmailEntries: [
            ada,
            {
              ...grace,
              ReplacementEmailContent: {
                ReplacementTemplate: {
                  ReplacementTemplateData: '{"name":{"first":"Grace"}}',
                },
              },
            },
          ],
        }),
      );
    });

    // Then the first entry has not been sent either.
    assertInstanceOf(error, SimSesUnsupportedOperationException);
    assertArrayEmpty(ses.sentEmails());
  });

  it("asks IAM about the bulk action", async () => {
    // Given a caller allowed to send single messages.
    const { simAws, ses } = await simAwsSendingEmail();
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["ses:SendEmail", "ses:SendTemplatedEmail"] },
      simAws,
    );

    // When it sends in bulk.
    const error = await assertThrowsErrorAsync(async () => {
      await ses.sendBulkEmail(new SendBulkEmailCommand(newsletter), {
        caller: { kind: "arn", arn: role.Arn },
      });
    });

    // Then IAM refuses the whole request.
    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(error.message, "ses:SendBulkTemplatedEmail");
  });
});
