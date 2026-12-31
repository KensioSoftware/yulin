import {
  CreateEmailIdentityCommand,
  GetAccountCommand,
  GetEmailIdentityCommand,
  PutAccountSendingAttributesCommand,
  PutEmailIdentityConfigurationSetAttributesCommand,
  PutEmailIdentityDkimAttributesCommand,
  PutEmailIdentityDkimSigningAttributesCommand,
  PutEmailIdentityFeedbackAttributesCommand,
  PutEmailIdentityMailFromAttributesCommand,
  SendEmailCommand,
} from "@aws-sdk/client-sesv2";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertFalse,
  assertIdentical,
  assertInstanceOf,
  assertNonNullable,
  assertObjectMatches,
  assertStringIncludes,
  assertThrowsErrorAsync,
  assertTrue,
  assertUndefined,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simAwsSendingEmail,
  simSesEventSetName,
  simSesEventWelcome,
} from "../../../test/ses/ses-event-fixture.js";
import { SimIamAccessDenied } from "../iam/error/sim-iam.error.js";
import { simIamRoleWithPolicyFactory } from "../iam/role/sim-iam-role-with-policy.factory.js";
import {
  SimSesBadRequestException,
  SimSesNotFoundException,
  SimSesSendingPausedException,
  SimSesUnsupportedOperationException,
} from "./error/sim-ses.error.js";
import type { SimSesV2 } from "./sim-ses-v2.js";

describe("SES identity attributes", () => {
  const identity = { EmailIdentity: "example.com" };

  const read = async (ses: SimSesV2) =>
    await ses.getEmailIdentity(new GetEmailIdentityCommand(identity));

  it("changes how an identity signs", async () => {
    // Given a verified domain signing with Easy DKIM.
    const { ses } = await simAwsSendingEmail();

    // When signing is turned off.
    await ses.putEmailIdentityDkimAttributes(
      new PutEmailIdentityDkimAttributesCommand(identity),
    );

    // Then the identity says so.
    const unsigned = await read(ses);

    assertFalse(unsigned.DkimAttributes?.SigningEnabled);

    // And its own key turns it back on.
    const own = await ses.putEmailIdentityDkimSigningAttributes(
      new PutEmailIdentityDkimSigningAttributesCommand({
        ...identity,
        SigningAttributesOrigin: "EXTERNAL",
        SigningAttributes: {
          DomainSigningSelector: "orders",
          DomainSigningPrivateKey: "a2V5",
        },
      }),
    );
    const external = await read(ses);

    assertIdentical(own.DkimStatus, "SUCCESS");
    assertObjectMatches(external.DkimAttributes, {
      SigningEnabled: true,
      SigningAttributesOrigin: "EXTERNAL",
    });

    // And it can go back to a key of the length asked for.
    const easy = await ses.putEmailIdentityDkimSigningAttributes(
      new PutEmailIdentityDkimSigningAttributesCommand({
        ...identity,
        SigningAttributesOrigin: "AWS_SES",
        SigningAttributes: { NextSigningKeyLength: "RSA_1024_BIT" },
      }),
    );

    assertArrayLength(easy.DkimTokens, 3);

    const back = await read(ses);

    assertObjectMatches(back.DkimAttributes, {
      SigningAttributesOrigin: "AWS_SES",
      NextSigningKeyLength: "RSA_1024_BIT",
    });
  });

  it("refuses signing attributes it cannot use", async () => {
    // Given a verified domain.
    const { ses } = await simAwsSendingEmail();

    // When it is given no key, half a key and another Region's key.
    const put = async (
      attributes: Omit<
        PutEmailIdentityDkimSigningAttributesCommand["input"],
        "EmailIdentity"
      >,
    ) =>
      await assertThrowsErrorAsync(async () => {
        await ses.putEmailIdentityDkimSigningAttributes(
          new PutEmailIdentityDkimSigningAttributesCommand({
            ...identity,
            ...attributes,
          }),
        );
      });
    const noKey = await put({ SigningAttributesOrigin: "EXTERNAL" });
    const halfKey = await put({
      SigningAttributesOrigin: "EXTERNAL",
      SigningAttributes: { DomainSigningSelector: "orders" },
    });
    const regional = await put({
      SigningAttributesOrigin: "AWS_SES_EU_WEST_2",
    });
    const nowhere = await put({ SigningAttributesOrigin: undefined });

    // And a key longer than SES makes, here and on a new identity.
    const tooLong = { NextSigningKeyLength: "RSA_4096_BIT" };
    const longKey = await assertThrowsErrorAsync(async () => {
      await ses.putEmailIdentityDkimSigningAttributes({
        input: {
          ...identity,
          SigningAttributesOrigin: "AWS_SES",
          SigningAttributes: tooLong,
        },
      });
    });
    const longNewKey = await assertThrowsErrorAsync(async () => {
      await ses.createEmailIdentity({
        input: {
          EmailIdentity: "example.net",
          DkimSigningAttributes: tooLong,
        },
      });
    });

    // Then a missing key or a wrong length is a bad request, and the others are
    // not simulated.
    assertInstanceOf(longKey, SimSesBadRequestException);
    assertInstanceOf(longNewKey, SimSesBadRequestException);
    assertInstanceOf(noKey, SimSesBadRequestException);
    assertInstanceOf(halfKey, SimSesBadRequestException);
    assertInstanceOf(regional, SimSesUnsupportedOperationException);
    assertInstanceOf(nowhere, SimSesUnsupportedOperationException);
  });

  it("sets and removes a custom MAIL FROM domain", async () => {
    // Given a verified domain.
    const { ses } = await simAwsSendingEmail();
    const put = async (MailFromDomain?: string, behaviour?: string) => {
      await ses.putEmailIdentityMailFromAttributes({
        input: {
          ...identity,
          MailFromDomain,
          BehaviorOnMxFailure: behaviour,
        },
      });
    };

    // When a subdomain is put.
    await ses.putEmailIdentityMailFromAttributes(
      new PutEmailIdentityMailFromAttributesCommand({
        ...identity,
        MailFromDomain: "mail.example.com",
        BehaviorOnMxFailure: "REJECT_MESSAGE",
      }),
    );

    // Then the identity has it.
    const given = await read(ses);

    assertObjectMatches(given.MailFromAttributes, {
      MailFromDomain: "mail.example.com",
      BehaviorOnMxFailure: "REJECT_MESSAGE",
    });

    // And an empty one takes it away.
    await put("");

    const removed = await read(ses);

    assertUndefined(removed.MailFromAttributes?.MailFromDomain);

    // And another domain, or a behaviour SES does not have, is refused.
    const elsewhere = await assertThrowsErrorAsync(async () => {
      await put("mail.example.net");
    });
    const unlabelled = await assertThrowsErrorAsync(async () => {
      await put(".example.com");
    });
    const address = await assertThrowsErrorAsync(async () => {
      await put("bounces@mail.example.com");
    });
    const misbehaving = await assertThrowsErrorAsync(async () => {
      await put("mail.example.com", "IGNORE");
    });

    assertInstanceOf(elsewhere, SimSesBadRequestException);
    assertInstanceOf(unlabelled, SimSesBadRequestException);
    assertInstanceOf(address, SimSesBadRequestException);
    assertInstanceOf(misbehaving, SimSesBadRequestException);
  });

  it("changes feedback forwarding", async () => {
    // Given an identity that forwards feedback by email.
    const { ses } = await simAwsSendingEmail();
    const before = await read(ses);

    assertTrue(before.FeedbackForwardingStatus);

    // When forwarding is turned off.
    await ses.putEmailIdentityFeedbackAttributes(
      new PutEmailIdentityFeedbackAttributesCommand(identity),
    );

    // Then the identity says so.
    const after = await read(ses);

    assertFalse(after.FeedbackForwardingStatus);
  });

  it("gives an identity a default configuration set", async () => {
    // Given an identity with no default set.
    const { ses } = await simAwsSendingEmail();
    const send = new SendEmailCommand({
      ...simSesEventWelcome,
      ConfigurationSetName: undefined,
    });

    // When it is given one, and then has it taken away.
    await ses.putEmailIdentityConfigurationSetAttributes(
      new PutEmailIdentityConfigurationSetAttributesCommand({
        ...identity,
        ConfigurationSetName: simSesEventSetName,
      }),
    );
    await ses.sendEmail(send);
    await ses.putEmailIdentityConfigurationSetAttributes(
      new PutEmailIdentityConfigurationSetAttributesCommand(identity),
    );
    await ses.sendEmail(send);

    // Then only the first send went through it.
    const [through, without] = ses.sentEmails();

    assertIdentical(through?.configurationSetName, simSesEventSetName);
    assertNonNullable(without);
    assertUndefined(without.configurationSetName);
  });

  it("refuses a default configuration set that does not exist", async () => {
    // Given no set of the name.
    const { ses } = await simAwsSendingEmail();
    const absent = { ConfigurationSetName: "absent" };

    // When an identity is given it, or created with it.
    const given = await assertThrowsErrorAsync(async () => {
      await ses.putEmailIdentityConfigurationSetAttributes(
        new PutEmailIdentityConfigurationSetAttributesCommand({
          ...identity,
          ...absent,
        }),
      );
    });
    const created = await assertThrowsErrorAsync(async () => {
      await ses.createEmailIdentity(
        new CreateEmailIdentityCommand({
          EmailIdentity: "example.net",
          ...absent,
        }),
      );
    });

    // Then neither is, and the second identity was not made.
    assertInstanceOf(given, SimSesNotFoundException);
    assertInstanceOf(created, SimSesNotFoundException);
    assertUndefined(ses.findIdentity("example.net"));
  });

  it("asks IAM about the identity", async () => {
    // Given a caller allowed to change another identity.
    const { simAws, ses } = await simAwsSendingEmail();
    const role = await simIamRoleWithPolicyFactory.make(
      {
        actions: ["ses:PutEmailIdentityFeedbackAttributes"],
        resource: "arn:aws:ses:us-east-1:888888888888:identity/example.net",
      },
      simAws,
    );

    // When it changes this one.
    const error = await assertThrowsErrorAsync(async () => {
      await ses.putEmailIdentityFeedbackAttributes(
        new PutEmailIdentityFeedbackAttributesCommand(identity),
        { caller: { kind: "arn", arn: role.Arn } },
      );
    });

    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(error.message, "identity/example.com");
  });

  it("pauses sending for the whole account", async () => {
    // Given an account that has paused sending.
    const { ses } = await simAwsSendingEmail();

    await ses.putAccountSendingAttributes(
      new PutAccountSendingAttributesCommand({ SendingEnabled: false }),
    );

    // When a message is sent.
    const error = await assertThrowsErrorAsync(async () => {
      await ses.sendEmail(new SendEmailCommand(simSesEventWelcome));
    });

    // Then it is refused, and the account says why.
    const paused = await ses.getAccount(new GetAccountCommand({}));

    assertInstanceOf(error, SimSesSendingPausedException);
    assertArrayEmpty(ses.sentEmails());
    assertFalse(paused.SendingEnabled);

    // And sending again works once it is back on.
    await ses.putAccountSendingAttributes(
      new PutAccountSendingAttributesCommand({ SendingEnabled: true }),
    );
    await ses.sendEmail(new SendEmailCommand(simSesEventWelcome));
    assertArrayLength(ses.sentEmails(), 1);
  });
});
