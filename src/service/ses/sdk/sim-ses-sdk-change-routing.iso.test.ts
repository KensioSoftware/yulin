import {
  CreateConfigurationSetCommand,
  CreateConfigurationSetEventDestinationCommand,
  DeleteConfigurationSetEventDestinationCommand,
  GetConfigurationSetEventDestinationsCommand,
  PutAccountSendingAttributesCommand,
  PutConfigurationSetDeliveryOptionsCommand,
  PutConfigurationSetReputationOptionsCommand,
  PutConfigurationSetSendingOptionsCommand,
  PutConfigurationSetSuppressionOptionsCommand,
  PutEmailIdentityConfigurationSetAttributesCommand,
  PutEmailIdentityDkimAttributesCommand,
  PutEmailIdentityDkimSigningAttributesCommand,
  PutEmailIdentityFeedbackAttributesCommand,
  PutEmailIdentityMailFromAttributesCommand,
  SendBulkEmailCommand,
  UpdateConfigurationSetEventDestinationCommand,
  SESv2Client,
} from "@aws-sdk/client-sesv2";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertIdentical,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import { SimSdk } from "../../../sdk/index.js";

describe("SES Commands that change stored state", () => {
  it("routes every Command that changes what is already there", async () => {
    // Given an intercepted client, with a template and a verified identity.
    using simSdk = new SimSdk();
    simSdk.intercept(SESv2Client);

    const client = new SESv2Client({ region: "eu-west-2" });
    const ses = simSdk.simAws
      .accountRegionScope(simSdk.simAws.defaultAccountId, "eu-west-2")
      .sesV2();
    const set = { ConfigurationSetName: "transactional" };
    const identity = { EmailIdentity: "example.com" };
    const destination = {
      ...set,
      EventDestinationName: "bounces",
      EventDestination: {
        Enabled: true,
        MatchingEventTypes: ["BOUNCE" as const],
        SnsDestination: {
          TopicArn: "arn:aws:sns:eu-west-2:888888888888:bounces",
        },
      },
    };

    ses.verifyIdentity("example.com");
    ses.verifyIdentity("example.org");

    // When each Command is sent.
    await client.send(new CreateConfigurationSetCommand(set));
    await client.send(new PutConfigurationSetSuppressionOptionsCommand(set));
    await client.send(new PutConfigurationSetDeliveryOptionsCommand(set));
    await client.send(new PutConfigurationSetReputationOptionsCommand(set));
    await client.send(
      new PutConfigurationSetSendingOptionsCommand({
        ...set,
        SendingEnabled: true,
      }),
    );
    await client.send(
      new CreateConfigurationSetEventDestinationCommand(destination),
    );
    await client.send(
      new UpdateConfigurationSetEventDestinationCommand(destination),
    );

    const { EventDestinations } = await client.send(
      new GetConfigurationSetEventDestinationsCommand(set),
    );

    await client.send(
      new DeleteConfigurationSetEventDestinationCommand(destination),
    );
    await client.send(new PutEmailIdentityDkimAttributesCommand(identity));

    const { DkimTokens } = await client.send(
      new PutEmailIdentityDkimSigningAttributesCommand({
        ...identity,
        SigningAttributesOrigin: "AWS_SES",
      }),
    );

    await client.send(new PutEmailIdentityMailFromAttributesCommand(identity));
    await client.send(new PutEmailIdentityFeedbackAttributesCommand(identity));
    await client.send(
      new PutEmailIdentityConfigurationSetAttributesCommand({
        ...identity,
        ...set,
      }),
    );
    await client.send(
      new PutAccountSendingAttributesCommand({ SendingEnabled: true }),
    );

    const { BulkEmailEntryResults } = await client.send(
      new SendBulkEmailCommand({
        FromEmailAddress: "hello@example.com",
        DefaultContent: {
          Template: { TemplateContent: { Subject: "News", Text: "Hi" } },
        },
        BulkEmailEntries: [
          { Destination: { ToAddresses: ["someone@example.org"] } },
        ],
      }),
    );

    // Then each reached simulated SES.
    assertArrayLength(EventDestinations, 1);
    assertArrayLength(DkimTokens, 3);
    assertArrayLength(BulkEmailEntryResults, 1);
    assertIdentical(BulkEmailEntryResults[0].Status, "SUCCESS");
    assertIdentical(ses.sentEmails()[0]?.configurationSetName, "transactional");
    assertArrayEmpty(
      ses.findConfigurationSet("transactional")?.eventDestinations.all ?? [],
    );
  });
});
