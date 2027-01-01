import {
  GetConfigurationSetCommand,
  PutConfigurationSetDeliveryOptionsCommand,
  PutConfigurationSetReputationOptionsCommand,
  PutConfigurationSetSendingOptionsCommand,
  PutConfigurationSetSuppressionOptionsCommand,
  PutSuppressedDestinationCommand,
  SendEmailCommand,
} from "@aws-sdk/client-sesv2";
import {
  assertArrayEmpty,
  assertInstanceOf,
  assertNonNullable,
  assertObjectMatches,
  assertStringIncludes,
  assertThrowsErrorAsync,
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
  SimSesNotFoundException,
  SimSesSendingPausedException,
  SimSesUnsupportedOperationException,
} from "./error/sim-ses.error.js";

describe("SES configuration set options", () => {
  const set = { ConfigurationSetName: simSesEventSetName };

  it("changes each group of options on its own", async () => {
    // Given a configuration set with the default options.
    const { ses } = await simAwsSendingEmail();

    // When each group is put.
    await ses.putConfigurationSetSuppressionOptions(
      new PutConfigurationSetSuppressionOptionsCommand({
        ...set,
        SuppressedReasons: ["COMPLAINT"],
      }),
    );
    await ses.putConfigurationSetDeliveryOptions(
      new PutConfigurationSetDeliveryOptionsCommand({
        ...set,
        TlsPolicy: "REQUIRE",
      }),
    );
    await ses.putConfigurationSetReputationOptions(
      new PutConfigurationSetReputationOptionsCommand({
        ...set,
        ReputationMetricsEnabled: true,
      }),
    );

    // Then the set reports all of them, and still sends.
    const changed = await ses.getConfigurationSet(
      new GetConfigurationSetCommand(set),
    );

    assertObjectMatches(changed, {
      SuppressionOptions: { SuppressedReasons: ["COMPLAINT"] },
      DeliveryOptions: { TlsPolicy: "REQUIRE" },
      ReputationOptions: { ReputationMetricsEnabled: true },
      SendingOptions: { SendingEnabled: true },
    });

    // And one put with no value goes back to off.
    await ses.putConfigurationSetReputationOptions(
      new PutConfigurationSetReputationOptionsCommand(set),
    );
    assertObjectMatches(
      await ses.getConfigurationSet(new GetConfigurationSetCommand(set)),
      { ReputationOptions: { ReputationMetricsEnabled: false } },
    );
  });

  it("applies a change to the next send", async () => {
    // Given a recipient suppressed for a bounce.
    const { ses } = await simAwsSendingEmail();
    const [recipient] = simSesEventWelcome.Destination.ToAddresses;

    await ses.putSuppressedDestination(
      new PutSuppressedDestinationCommand({
        EmailAddress: recipient,
        Reason: "BOUNCE",
      }),
    );

    // When the set stops suppressing.
    await ses.putConfigurationSetSuppressionOptions(
      new PutConfigurationSetSuppressionOptionsCommand(set),
    );
    await ses.sendEmail(new SendEmailCommand(simSesEventWelcome));

    // Then the recipient is not held back.
    const [email] = ses.sentEmails();

    assertNonNullable(email);
    assertArrayEmpty(email.suppressedRecipients);

    // And a set put with sending off refuses the next one.
    await ses.putConfigurationSetSendingOptions(
      new PutConfigurationSetSendingOptionsCommand(set),
    );

    const error = await assertThrowsErrorAsync(async () => {
      await ses.sendEmail(new SendEmailCommand(simSesEventWelcome));
    });

    assertInstanceOf(error, SimSesSendingPausedException);
  });

  it("refuses a set that does not exist", async () => {
    // Given no set of the name.
    const { ses } = await simAwsSendingEmail();

    // When its options are put.
    const error = await assertThrowsErrorAsync(async () => {
      await ses.putConfigurationSetSendingOptions(
        new PutConfigurationSetSendingOptionsCommand({
          ConfigurationSetName: "absent",
          SendingEnabled: true,
        }),
      );
    });

    assertInstanceOf(error, SimSesNotFoundException);
  });

  it("asks IAM about the set", async () => {
    // Given a caller allowed to change another set.
    const { simAws, ses } = await simAwsSendingEmail();
    const role = await simIamRoleWithPolicyFactory.make(
      {
        actions: ["ses:PutConfigurationSetSendingOptions"],
        resource:
          "arn:aws:ses:us-east-1:888888888888:configuration-set/marketing",
      },
      simAws,
    );

    // When it changes this one.
    const error = await assertThrowsErrorAsync(async () => {
      await ses.putConfigurationSetSendingOptions(
        new PutConfigurationSetSendingOptionsCommand({
          ...set,
          SendingEnabled: false,
        }),
        { caller: { kind: "arn", arn: role.Arn } },
      );
    });

    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(
      error.message,
      `configuration-set/${simSesEventSetName}`,
    );
  });

  it("refuses the options it does not act on by name", async () => {
    // Given a configuration set.
    const { ses } = await simAwsSendingEmail();

    // When options outside what is simulated are put, or created with.
    const errors = [
      await assertThrowsErrorAsync(async () => {
        await ses.putConfigurationSetSuppressionOptions({
          input: { ...set, SuppressionScope: "TENANT" },
        });
      }),
      await assertThrowsErrorAsync(async () => {
        await ses.putConfigurationSetSuppressionOptions({
          input: { ...set, ValidationOptions: {} },
        });
      }),
      await assertThrowsErrorAsync(async () => {
        await ses.putConfigurationSetDeliveryOptions({
          input: { ...set, SharedPoolDeliveryMode: "STANDARD" },
        });
      }),
      await assertThrowsErrorAsync(async () => {
        await ses.createConfigurationSet({
          input: { ConfigurationSetName: "archived", ArchivingOptions: {} },
        });
      }),
    ];

    // Then each is refused.
    for (const error of errors) {
      assertInstanceOf(error, SimSesUnsupportedOperationException);
    }
  });
});
