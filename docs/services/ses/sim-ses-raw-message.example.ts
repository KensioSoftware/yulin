/**
 * Sending a MIME message and asserting on its parts.
 */

import { SendEmailCommand } from "@aws-sdk/client-sesv2";

import { SimAws } from "@kensio/yulin";

const ses = new SimAws().sesV2();

ses.verifyIdentity("example.com");
ses.verifyIdentity("someone@example.org");

const message = [
  "From: Orders <orders@example.com>",
  "To: someone@example.org",
  "Subject: Your receipt",
  "X-Order-Id: order-1",
  "Content-Type: multipart/mixed; boundary=part",
  "",
  "--part",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "Your receipt is attached.",
  "--part",
  "Content-Type: application/pdf",
  "Content-Disposition: attachment; filename=receipt.pdf",
  "Content-Transfer-Encoding: base64",
  "",
  "cmVjZWlwdA==",
  "--part--",
].join("\r\n");

await ses.sendEmail(
  new SendEmailCommand({
    Content: { Raw: { Data: new TextEncoder().encode(message) } },
  }),
);

const [email] = ses.sentEmails();

// "Your receipt" "Your receipt is attached." "receipt.pdf"
console.log(email?.subject, email?.body.text, email?.attachments[0]?.fileName);

// "X-Order-Id" "order-1"
console.log(email?.headers[0]?.name, email?.headers[0]?.value);
