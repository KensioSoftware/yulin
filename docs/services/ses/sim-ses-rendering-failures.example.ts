/**
 * Finding the message SES accepted and could not render.
 */

import { SendEmailCommand } from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const ses = new SimAws().sesV2();

ses.verifyIdentity("hello@example.com");
ses.verifyIdentity("someone@example.org");

await ses.sendEmail(
  new SendEmailCommand({
    FromEmailAddress: "hello@example.com",
    Destination: { ToAddresses: ["someone@example.org"] },
    Content: {
      Template: {
        TemplateContent: {
          Subject: "Your order",
          Text: "Hi {{name}}, order {{orderId}} is on its way.",
        },
        TemplateData: '{"name":"Ada"}',
      },
    },
  }),
);

// 0
console.log(ses.sentEmails().length);

// "Attribute 'orderId' is not present in the rendering data."
console.log(ses.renderingFailures().at(0)?.errorMessage);
