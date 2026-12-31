import {
  CreateConfigurationSetEventDestinationCommand,
  DeleteConfigurationSetEventDestinationCommand,
  type EventDestinationDefinition,
  GetConfigurationSetEventDestinationsCommand,
  UpdateConfigurationSetEventDestinationCommand,
} from "@aws-sdk/client-sesv2";
import { faker } from "@faker-js/faker";
import {
  assertArrayEmpty,
  assertArrayLength,
  assertInstanceOf,
  assertObjectEquals,
  assertStringIncludes,
  assertThrowsErrorAsync,
} from "@kensio/smartass";
import { describe, it } from "vitest";

import {
  simAwsSendingEmail,
  simSesEventSetName,
} from "../../../test/ses/ses-event-fixture.js";
import { simIamRoleWithPolicyFactory } from "../iam/role/sim-iam-role-with-policy.factory.js";
import { SimIamAccessDenied } from "../iam/error/sim-iam.error.js";
import type { SimSesError } from "./error/sim-ses.error.js";
import {
  SimSesAlreadyExistsException,
  SimSesBadRequestException,
  SimSesLimitExceededException,
  SimSesNotFoundException,
  SimSesUnsupportedOperationException,
} from "./error/sim-ses.error.js";
import type { SimSesV2 } from "./sim-ses-v2.js";

describe("SES event destinations", () => {
  const topic: EventDestinationDefinition = {
    Enabled: true,
    MatchingEventTypes: ["BOUNCE", "COMPLAINT"],
    SnsDestination: { TopicArn: "arn:aws:sns:us-east-1:888888888888:bounces" },
  };

  const firehose = {
    DeliveryStreamArn:
      "arn:aws:firehose:us-east-1:888888888888:deliverystream/email-events",
    IamRoleArn: "arn:aws:iam::888888888888:role/EmailEventWriter",
  };

  async function create(
    ses: SimSesV2,
    destination: EventDestinationDefinition | undefined,
    name: string = faker.string.alphanumeric(12),
  ): Promise<void> {
    await ses.createConfigurationSetEventDestination(
      new CreateConfigurationSetEventDestinationCommand({
        ConfigurationSetName: simSesEventSetName,
        EventDestinationName: name,
        EventDestination: destination,
      }),
    );
  }

  it("creates, updates, reports and deletes a destination", async () => {
    // Given a configuration set.
    const { ses } = await simAwsSendingEmail();
    const set = { ConfigurationSetName: simSesEventSetName };
    const named = { ...set, EventDestinationName: "bounces" };
    const read = async () =>
      await ses.getConfigurationSetEventDestinations(
        new GetConfigurationSetEventDestinationsCommand(set),
      );

    // When a destination is created.
    await create(ses, topic, "bounces");

    // Then it is reported as it was given.
    const created = await read();

    assertArrayLength(created.EventDestinations, 1);
    assertObjectEquals(created.EventDestinations[0], {
      Name: "bounces",
      ...topic,
    });

    // And changing the report changes nothing in SES.
    created.EventDestinations[0].MatchingEventTypes?.splice(0);

    const reread = await read();

    assertObjectEquals(reread, {
      $metadata: {},
      EventDestinations: [{ Name: "bounces", ...topic }],
    });

    // And an update replaces all of it.
    await ses.updateConfigurationSetEventDestination(
      new UpdateConfigurationSetEventDestinationCommand({
        ...named,
        EventDestination: {
          MatchingEventTypes: ["SEND"],
          KinesisFirehoseDestination: firehose,
        },
      }),
    );

    const updated = await read();

    assertArrayLength(updated.EventDestinations, 1);
    assertObjectEquals(updated.EventDestinations[0], {
      Name: "bounces",
      Enabled: false,
      MatchingEventTypes: ["SEND"],
      KinesisFirehoseDestination: firehose,
    });

    // And a deletion leaves the set with none.
    await ses.deleteConfigurationSetEventDestination(
      new DeleteConfigurationSetEventDestinationCommand(named),
    );

    const deleted = await read();

    assertArrayEmpty(deleted.EventDestinations ?? []);
  });

  it("reports the other kinds of destination as they were given", async () => {
    // Given the default event bus and a set of CloudWatch dimensions.
    const { ses } = await simAwsSendingEmail();
    const eventBridge = {
      EventBridgeDestination: {
        EventBusArn: "arn:aws:events:us-east-1:888888888888:event-bus/default",
      },
    };
    const cloudWatch = {
      CloudWatchDestination: {
        DimensionConfigurations: [
          {
            DimensionName: "campaign",
            DimensionValueSource: "MESSAGE_TAG" as const,
            DefaultDimensionValue: "none",
          },
        ],
      },
    };
    const rest = { Enabled: true, MatchingEventTypes: ["SEND" as const] };

    // When a destination is created for each.
    await create(ses, { ...rest, ...eventBridge }, "bus");
    await create(ses, { ...rest, ...cloudWatch }, "metrics");

    // Then both come back.
    const { EventDestinations } =
      await ses.getConfigurationSetEventDestinations({
        input: { ConfigurationSetName: simSesEventSetName },
      });

    assertArrayLength(EventDestinations, 2);
    assertObjectEquals(EventDestinations[0], {
      Name: "bus",
      ...rest,
      ...eventBridge,
    });
    assertObjectEquals(EventDestinations[1], {
      Name: "metrics",
      ...rest,
      ...cloudWatch,
    });
  });

  const dimension = {
    DimensionName: "campaign",
    DimensionValueSource: "MESSAGE_TAG",
    DefaultDimensionValue: "none",
  };
  const cloudWatchWith = (changes: object): object => ({
    SnsDestination: undefined,
    CloudWatchDestination: {
      DimensionConfigurations: [{ ...dimension, ...changes }],
    },
  });

  it.each<[string, object, new (message: string) => SimSesError]>([
    ["no event type", { MatchingEventTypes: [] }, SimSesBadRequestException],
    [
      "an unknown event type",
      { MatchingEventTypes: ["READ"] },
      SimSesBadRequestException,
    ],
    [
      "nowhere to publish",
      { SnsDestination: undefined },
      SimSesBadRequestException,
    ],
    [
      "two places to publish",
      { KinesisFirehoseDestination: firehose },
      SimSesBadRequestException,
    ],
    [
      "a FIFO topic",
      {
        SnsDestination: {
          TopicArn: "arn:aws:sns:us-east-1:888888888888:bounces.fifo",
        },
      },
      SimSesBadRequestException,
    ],
    ["no topic", { SnsDestination: {} }, SimSesBadRequestException],
    [
      "a custom event bus",
      {
        SnsDestination: undefined,
        EventBridgeDestination: {
          EventBusArn: "arn:aws:events:us-east-1:888888888888:event-bus/email",
        },
      },
      SimSesBadRequestException,
    ],
    [
      "no event bus",
      { SnsDestination: undefined, EventBridgeDestination: {} },
      SimSesBadRequestException,
    ],
    [
      "a delivery stream with an empty ARN",
      {
        SnsDestination: undefined,
        KinesisFirehoseDestination: { ...firehose, DeliveryStreamArn: "" },
      },
      SimSesBadRequestException,
    ],
    [
      "a delivery stream with no Role",
      {
        SnsDestination: undefined,
        KinesisFirehoseDestination: {
          DeliveryStreamArn: firehose.DeliveryStreamArn,
        },
      },
      SimSesBadRequestException,
    ],
    [
      "no dimensions",
      { SnsDestination: undefined, CloudWatchDestination: {} },
      SimSesBadRequestException,
    ],
    [
      "a dimension with no name",
      cloudWatchWith({ DimensionName: undefined }),
      SimSesBadRequestException,
    ],
    [
      "a dimension with no value source",
      cloudWatchWith({ DimensionValueSource: undefined }),
      SimSesBadRequestException,
    ],
    [
      "a dimension with no default",
      cloudWatchWith({ DefaultDimensionValue: undefined }),
      SimSesBadRequestException,
    ],
    [
      "Amazon Pinpoint",
      { SnsDestination: undefined, PinpointDestination: {} },
      SimSesUnsupportedOperationException,
    ],
  ])("refuses a destination with %s", async (_, changes, expected) => {
    // Given a definition that is wrong in one way.
    const { ses } = await simAwsSendingEmail();

    // When it is created.
    const error = await assertThrowsErrorAsync(async () => {
      await create(ses, { ...topic, ...changes });
    });

    // Then SES refuses it.
    assertInstanceOf(error, expected);
  });

  it("refuses a request with no definition or a bad name", async () => {
    // Given a configuration set.
    const { ses } = await simAwsSendingEmail();

    // When a destination has no definition, no name, or a name with a space.
    const errors = [
      await assertThrowsErrorAsync(async () => {
        await create(ses, undefined);
      }),
      await assertThrowsErrorAsync(async () => {
        await create(ses, topic, "email events");
      }),
      await assertThrowsErrorAsync(async () => {
        await ses.createConfigurationSetEventDestination({
          input: {
            ConfigurationSetName: simSesEventSetName,
            EventDestination: topic,
          },
        });
      }),
    ];

    // Then each is a bad request.
    for (const error of errors) {
      assertInstanceOf(error, SimSesBadRequestException);
    }
  });

  it("refuses a duplicate, a missing one and an eleventh", async () => {
    // Given a set with one destination.
    const { ses } = await simAwsSendingEmail();

    await create(ses, topic, "bounces");

    // When the same name is created again, and an absent one is deleted.
    const duplicate = await assertThrowsErrorAsync(async () => {
      await create(ses, topic, "bounces");
    });
    const missing = await assertThrowsErrorAsync(async () => {
      await ses.deleteConfigurationSetEventDestination({
        input: {
          ConfigurationSetName: simSesEventSetName,
          EventDestinationName: "absent",
        },
      });
    });

    // Then each is refused by its own error.
    assertInstanceOf(duplicate, SimSesAlreadyExistsException);
    assertInstanceOf(missing, SimSesNotFoundException);

    // And a set holds ten of them.
    await Promise.all(
      Array.from({ length: 9 }, async () => {
        await create(ses, topic);
      }),
    );

    const eleventh = await assertThrowsErrorAsync(async () => {
      await create(ses, topic);
    });

    assertInstanceOf(eleventh, SimSesLimitExceededException);
  });

  it("needs iam:PassRole for the Role of a delivery stream", async () => {
    // Given a caller allowed to create destinations and nothing else.
    const { simAws, ses } = await simAwsSendingEmail();
    const role = await simIamRoleWithPolicyFactory.make(
      { actions: ["ses:CreateConfigurationSetEventDestination"] },
      simAws,
    );
    const caller = { kind: "arn", arn: role.Arn } as const;
    const request = (destination: EventDestinationDefinition, name: string) =>
      ses.createConfigurationSetEventDestination(
        new CreateConfigurationSetEventDestinationCommand({
          ConfigurationSetName: simSesEventSetName,
          EventDestinationName: name,
          EventDestination: destination,
        }),
        { caller },
      );

    // When it creates one for a topic and one for a delivery stream.
    await request(topic, "bounces");

    const error = await assertThrowsErrorAsync(async () => {
      await request(
        {
          MatchingEventTypes: ["SEND"],
          KinesisFirehoseDestination: firehose,
        },
        "stream",
      );
    });

    // Then only the delivery stream needs the Role to be passed.
    assertInstanceOf(error, SimIamAccessDenied);
    assertStringIncludes(error.message, "iam:PassRole");
  });
});
