import { SendEmailCommand } from "@aws-sdk/client-sesv2";
import {
  assertArrayLength,
  assertNonNullable,
  assertStringIncludes,
} from "@kensio/smartass";
import { describe, it, vi } from "vitest";

import {
  simSesEventSetName,
  simSesEventWelcome,
  simSesPublishesTo,
} from "../../../../../test/ses/ses-event-fixture.js";
import { SimSesV2 } from "../../sim-ses-v2.js";

describe("SES events outside a SimAws", () => {
  it("has nowhere to publish without a SimAws around it", async () => {
    // Given a simulated SES made on its own.
    const ses = new SimSesV2();

    ses.verifyIdentity("example.com");
    ses.verifyIdentity("example.org");
    await ses.createConfigurationSet({
      input: { ConfigurationSetName: simSesEventSetName },
    });
    await simSesPublishesTo(ses, {
      SnsDestination: { TopicArn: "arn:aws:sns:us-east-1:888888888888:orders" },
    });

    vi.spyOn(console, "warn").mockReturnValue(undefined);

    // When a message is sent.
    await ses.sendEmail(new SendEmailCommand(simSesEventWelcome));
    await vi.waitFor(() => {
      assertArrayLength(ses.eventDeliveryFailures(), 2);
    });

    // Then the failure says where events can be published from.
    const [failure] = ses.eventDeliveryFailures();

    assertNonNullable(failure);
    assertStringIncludes(failure.reason, "through SimAws");
  });
});
