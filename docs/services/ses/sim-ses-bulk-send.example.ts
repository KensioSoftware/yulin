/**
 * Sending one template to two people, with data for each.
 */

import {
  CreateEmailTemplateCommand,
  SendBulkEmailCommand,
} from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const ses = new SimAws().sesV2();

ses.verifyIdentity("example.com");
ses.verifyIdentity("example.org");

await ses.createEmailTemplate(
  new CreateEmailTemplateCommand({
    TemplateName: "newsletter",
    TemplateContent: { Subject: "News", Text: "Hi {{name}}" },
  }),
);

const { BulkEmailEntryResults } = await ses.sendBulkEmail(
  new SendBulkEmailCommand({
    FromEmailAddress: "hello@example.com",
    DefaultContent: {
      Template: {
        TemplateName: "newsletter",
        TemplateData: '{"name":"reader"}',
      },
    },
    BulkEmailEntries: [
      {
        Destination: { ToAddresses: ["ada@example.org"] },
        ReplacementEmailContent: {
          ReplacementTemplate: { ReplacementTemplateData: '{"name":"Ada"}' },
        },
      },
      { Destination: { ToAddresses: ["grace@example.org"] } },
    ],
  }),
);

// ["SUCCESS", "SUCCESS"]
console.log(BulkEmailEntryResults?.map(({ Status }) => Status));

// ["Hi Ada", "Hi reader"]
console.log(ses.sentEmails().map((email) => email.body.text));
