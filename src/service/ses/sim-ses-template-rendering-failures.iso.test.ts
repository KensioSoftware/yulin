import {
  CreateEmailTemplateCommand,
  GetAccountCommand,
  SendEmailCommand,
} from "@aws-sdk/client-sesv2";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
  assertNonNullable,
  assertObjectEquals,
  assertStringIncludes,
  assertUndefined,
} from "@kensio/smartass";
import { beforeEach, describe, it, vi } from "vitest";

import { SimAws } from "../aws/sim-aws.js";
import type { SimSesV2 } from "./sim-ses-v2.js";

describe("SimSesV2 rendering failures", () => {
  const warnings: string[] = [];

  beforeEach(() => {
    warnings.length = 0;
    vi.spyOn(console, "warn").mockImplementation((warning: string) => {
      warnings.push(warning);
    });
  });

  async function sesWithOrderTemplate(): Promise<SimSesV2> {
    const ses = new SimAws().sesV2();

    ses.verifyIdentity("hello@example.com");
    ses.verifyIdentity("someone@example.org");
    await ses.createEmailTemplate(
      new CreateEmailTemplateCommand({
        TemplateName: "shipped",
        TemplateContent: {
          Subject: "Shipped",
          Text: "Hi {{name}}, your order {{orderId}} is on its way.",
        },
      }),
    );

    return ses;
  }

  function orderSend(templateData?: string): SendEmailCommand {
    return new SendEmailCommand({
      FromEmailAddress: "hello@example.com",
      Destination: { ToAddresses: ["someone@example.org"] },
      Content: {
        Template: { TemplateName: "shipped", TemplateData: templateData },
      },
    });
  }

  it("accepts a message the data does not fill and never sends it", async () => {
    // Given a template naming an order id.
    const ses = await sesWithOrderTemplate();

    // When a message is sent with no order id in its data.
    const { MessageId: messageId } = await ses.sendEmail(
      orderSend('{"name":"Ada"}'),
    );

    // Then the caller is told the message was accepted, as SES tells it.
    assertNonNullable(messageId);

    // And no message went out.
    assertArrayEmpty(ses.sentEmails());
    const account = await ses.getAccount(new GetAccountCommand({}));
    assertIdentical(account.SendQuota?.SentLast24Hours, 0);

    // And the failure says which attribute was missing.
    const [failure] = ses.renderingFailures();
    assertNonNullable(failure);
    assertIdentical(failure.messageId, messageId);
    assertIdentical(failure.templateName, "shipped");
    assertObjectEquals(failure.templateData, { name: "Ada" });
    assertObjectEquals(failure.destination, {
      toAddresses: ["someone@example.org"],
      ccAddresses: [],
      bccAddresses: [],
    });
    assertIdentical(
      failure.errorMessage,
      "Attribute 'orderId' is not present in the rendering data.",
    );
  });

  it("reads a send with no template data as empty data", async () => {
    // Given a template with placeholders.
    const ses = await sesWithOrderTemplate();

    // When a message is sent with no TemplateData at all.
    await ses.sendEmail(orderSend());

    // Then the first placeholder fails to render.
    const [failure] = ses.renderingFailures();
    assertNonNullable(failure);
    assertObjectEquals(failure.templateData, {});
    assertStringIncludes(failure.errorMessage, "'name'");
  });

  it("warns once about each distinct failure", async () => {
    // Given a template naming two values.
    const ses = await sesWithOrderTemplate();

    // When the same data is missing twice, and then different data.
    await ses.sendEmail(orderSend('{"name":"Ada"}'));
    await ses.sendEmail(orderSend('{"name":"Grace"}'));
    await ses.sendEmail(orderSend("{}"));

    // Then every failure is kept and each cause is warned about once.
    assertArrayLength(ses.renderingFailures(), 3);
    assertArrayLength(warnings, 2);
    assertStringIncludes(warnings[0], "(shipped)");
    assertStringIncludes(warnings[0], "'orderId'");
    assertStringIncludes(warnings[1], "'name'");
  });

  it("records a failure in wording the send carried itself", async () => {
    // Given a simulated SES with both ends verified.
    const ses = await sesWithOrderTemplate();

    // When a message with inline wording lacks a value.
    await ses.sendEmail(
      new SendEmailCommand({
        FromEmailAddress: "hello@example.com",
        Destination: { ToAddresses: ["someone@example.org"] },
        Content: { Template: { TemplateContent: { Text: "Hi {{name}}" } } },
      }),
    );

    // Then the failure names no stored template.
    const [failure] = ses.renderingFailures();
    assertNonNullable(failure);
    assertUndefined(failure.templateName);
  });
});
